import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { GEMINI_MODEL, CACHE_ENTRIES, CEREBRAS_MODEL, GROQ_LAST_RESORT_MODEL, GROQ_SEARCH_MODELS, GROQ_MAX_OUTPUT_TOKENS, GROQ_PRIMARY_MODEL, GROQ_TRANSCRIBE_MODEL, MAX_RETRY_WAIT_SECONDS, MODEL_ATTEMPTS, MODEL_TIMEOUT_MS } from './config.js';
import { findSchemaErrors } from './schema.js';

const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const GROQ_URL = 'https://api.groq.com/openai/v1';
const CEREBRAS_URL = 'https://api.cerebras.ai/v1';
const promptCache = new Map();
const answerCache = new Map();
// A story is checked for private details after it returns, so a cached one would repeat a leak on every retry.
const UNCACHED_PROMPTS = new Set(['story']);

export class UpstreamError extends Error {}

// Each prompt is prompts/<name>.md (system instruction) plus prompts/<name>.schema.json (response schema).
async function loadPrompt(name) {
  if (!promptCache.has(name)) {
    const [system, schema] = await Promise.all([
      readFile(new URL(`./prompts/${name}.md`, import.meta.url), 'utf8'),
      readFile(new URL(`./prompts/${name}.schema.json`, import.meta.url), 'utf8').then(JSON.parse),
    ]);
    promptCache.set(name, { system, schema });
  }
  return promptCache.get(name);
}

// User data is wrapped in tags so the prompt can treat it as data, not instructions.
const INPUT_TAG = /<\/?\s*user_input[^>]*>/gi;

// Stripping repeats until nothing changes, so nested tags such as "</user_</user_input>input>" cannot rebuild one.
export function fence(text) {
  let clean = text;
  for (let previous = ''; previous !== clean;) { previous = clean; clean = clean.replace(INPUT_TAG, ''); }
  return `<user_input>${clean}</user_input>`;
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function postJson(fetchImpl, url, headers, body, isRetry = false) {
  const res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(MODEL_TIMEOUT_MS) });
  const waitSeconds = Number(res.headers?.get?.('retry-after'));
  if (res.status === 429 && !isRetry && waitSeconds > 0 && waitSeconds <= MAX_RETRY_WAIT_SECONDS) {
    await sleep(waitSeconds * 1000);
    return postJson(fetchImpl, url, headers, body, true);
  }
  if (!res.ok) {
    console.error(`model ${res.status} from ${new URL(url).host}: ${(await res.text()).slice(0, 200)}`);
    throw new UpstreamError('The AI service is busy. Try again in a minute.');
  }
  return res.json();
}

async function askGemini({ system, schema, text, audio }, fetchImpl) {
  const parts = [...(audio ? [{ inlineData: { mimeType: audio.mimeType, data: audio.data } }] : []), { text: fence(text) }];
  const body = await postJson(fetchImpl, GEMINI_URL, { 'x-goog-api-key': process.env.GEMINI_API_KEY }, {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: schema },
  });
  return body.candidates?.[0]?.content?.parts?.[0]?.text;
}
askGemini.label = GEMINI_MODEL;

async function transcribeWithGroq(audio, fetchImpl) {
  const form = new FormData();
  form.append('file', new Blob([Buffer.from(audio.data, 'base64')], { type: audio.mimeType }), `question.${audio.mimeType.split('/')[1]}`);
  form.append('model', GROQ_TRANSCRIBE_MODEL);
  const res = await fetchImpl(`${GROQ_URL}/audio/transcriptions`, { method: 'POST', headers: { authorization: `Bearer ${process.env.GROQ_API_KEY}` }, body: form, signal: AbortSignal.timeout(MODEL_TIMEOUT_MS) });
  if (!res.ok) throw new UpstreamError('Could not hear the question. Try again or type it.');
  return (await res.json()).text;
}

// Groq and Cerebras both speak the OpenAI chat format; a spoken question reaches them as Groq's Whisper transcript.
const askOpenAiCompatible = (baseUrl, keyName, model) => Object.assign(async function askChatModel({ system, schema, text, transcript }, fetchImpl) {
  const spoken = transcript ? `\nThe user's spoken question, transcribed: ${await transcript()}` : '';
  const body = await postJson(fetchImpl, `${baseUrl}/chat/completions`, { authorization: `Bearer ${process.env[keyName]}` }, {
    model,
    temperature: 0.2,
    reasoning_effort: 'low',
    max_completion_tokens: GROQ_MAX_OUTPUT_TOKENS,
    response_format: { type: 'json_schema', json_schema: { name: 'answer', schema, strict: false } },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: fence(text + spoken) },
    ],
  });
  return body.choices?.[0]?.message?.content;
}, { label: model });

/** Providers with a key set, in order of preference. */
export function availableProviders(env = process.env) {
  const groq = (model) => env.GROQ_API_KEY && askOpenAiCompatible(GROQ_URL, 'GROQ_API_KEY', model);
  const cerebras = env.CEREBRAS_API_KEY && askOpenAiCompatible(CEREBRAS_URL, 'CEREBRAS_API_KEY', CEREBRAS_MODEL);
  return [groq(GROQ_PRIMARY_MODEL), cerebras, env.GEMINI_API_KEY && askGemini, groq(GROQ_LAST_RESORT_MODEL)].filter(Boolean);
}

function parseAnswer(text, schema) {
  try {
    const answer = JSON.parse(text);
    return findSchemaErrors(schema, answer).length === 0 ? answer : null;
  } catch {
    return null;
  }
}

function remember(key, answer) {
  if (answerCache.size >= CACHE_ENTRIES) answerCache.delete(answerCache.keys().next().value);
  answerCache.set(key, answer);
  return answer;
}

/**
 * Returns JSON matching the prompt's schema. Identical requests are served from memory.
 * Retries once on a malformed answer and moves to the next provider when one is down or rate limited.
 * onSource receives { model, ms, isCached, at } so the page can show where the answer came from.
 */
export async function runPrompt(name, { text, audio }, fetchImpl = fetch, onSource = () => {}) {
  const key = createHash('sha256').update(`${name}\n${text}\n${audio?.data || ''}`).digest('hex');
  const isCacheable = !UNCACHED_PROMPTS.has(name);
  if (isCacheable && answerCache.has(key)) {
    const cached = answerCache.get(key);
    onSource({ ...cached.source, isCached: true });
    return cached.answer;
  }
  const started = Date.now();
  const providers = availableProviders();
  if (!providers.length) throw new UpstreamError('No AI key is set on the server. Set GROQ_API_KEY or GEMINI_API_KEY.');
  let heard;
  // Every Groq model and retry reuses one transcription; Gemini takes the audio directly.
  const transcript = audio ? () => (heard ??= transcribeWithGroq(audio, fetchImpl)) : null;
  const prompt = { ...(await loadPrompt(name)), text, audio, transcript };
  for (const provider of providers) {
    try {
      for (let attempt = 1; attempt <= MODEL_ATTEMPTS; attempt++) {
        const answer = parseAnswer(await provider(prompt, fetchImpl), prompt.schema);
        if (answer) {
          const source = { model: provider.label, ms: Date.now() - started, isCached: false, at: new Date().toISOString() };
          onSource(source);
          return isCacheable ? remember(key, { answer, source }).answer : answer;
        }
        console.error(`prompt ${name}: answer did not match schema on attempt ${attempt}`);
      }
    } catch (err) {
      if (!(err instanceof UpstreamError) && err.name !== 'TimeoutError') throw err;
      console.error(`prompt ${name}: ${provider.label} failed: ${err.name}`);
    }
  }
  throw new UpstreamError('The AI could not give a clear answer right now. Try again in a minute.');
}

// Search results arrive as nested objects whose shape differs by provider; anything with a url and a title counts.
function collectSources(node, found = []) {
  if (Array.isArray(node)) node.forEach((n) => collectSources(n, found));
  else if (node && typeof node === 'object') {
    const url = node.url || node.uri;
    if (typeof url === 'string' && /^https:\/\//.test(url)) found.push({ title: String(node.title || new URL(url).hostname), url });
    else Object.values(node).forEach((v) => collectSources(v, found));
  }
  return found;
}

const firstJsonObject = (text) => {
  const start = text?.indexOf('{') ?? -1;
  const end = text?.lastIndexOf('}') ?? -1;
  return start >= 0 && end > start ? text.slice(start, end + 1) : null;
};

const searchWithGroq = (model) => Object.assign(async function searchWithGroqModel({ system, text }, fetchImpl) {
  const body = await postJson(fetchImpl, `${GROQ_URL}/chat/completions`, { authorization: `Bearer ${process.env.GROQ_API_KEY}` }, {
    model,
    temperature: 0.2,
    messages: [{ role: 'system', content: system }, { role: 'user', content: fence(text) }],
  });
  const message = body.choices?.[0]?.message;
  return { text: message?.content, sources: collectSources(message?.executed_tools || []) };
}, { label: model });

async function searchWithGemini({ system, text }, fetchImpl) {
  const body = await postJson(fetchImpl, GEMINI_URL, { 'x-goog-api-key': process.env.GEMINI_API_KEY }, {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: fence(text) }] }],
    tools: [{ google_search: {} }],
    generationConfig: { temperature: 0.2 },
  });
  const candidate = body.candidates?.[0];
  return { text: candidate?.content?.parts?.map((p) => p.text || '').join(''), sources: collectSources(candidate?.groundingMetadata?.groundingChunks || []) };
}
searchWithGemini.label = `${GEMINI_MODEL} with Google Search`;

/**
 * Runs a prompt with live web search. Returns { answer, sources }: the parsed JSON answer and the pages the search
 * actually returned, taken from provider metadata, never from the model's text. Not cached, since results go stale.
 */
export async function searchPrompt(name, { text }, fetchImpl = fetch, onSource = () => {}) {
  const started = Date.now();
  const searchers = [...(process.env.GROQ_API_KEY ? GROQ_SEARCH_MODELS.map(searchWithGroq) : []), process.env.GEMINI_API_KEY && searchWithGemini].filter(Boolean);
  if (!searchers.length) throw new UpstreamError('No AI key is set on the server. Set GROQ_API_KEY or GEMINI_API_KEY.');
  const { system, schema } = await loadPrompt(name);
  for (const searcher of searchers) {
    try {
      const { text: reply, sources } = await searcher({ system, text }, fetchImpl);
      const answer = parseAnswer(firstJsonObject(reply), schema);
      if (answer) {
        onSource({ model: searcher.label, ms: Date.now() - started, isCached: false, at: new Date().toISOString() });
        return { answer, sources };
      }
      console.error(`prompt ${name}: ${searcher.label} reply was not valid JSON`);
    } catch (err) {
      if (!(err instanceof UpstreamError) && err.name !== 'TimeoutError') throw err;
      console.error(`prompt ${name}: ${searcher.label} failed: ${err.name}`);
    }
  }
  throw new UpstreamError('The web search is busy right now. Try again in a minute.');
}
