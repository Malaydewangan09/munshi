import { readFile } from 'node:fs/promises';
import { GEMINI_MODEL, GEMINI_TIMEOUT_MS, MODEL_ATTEMPTS } from './config.js';
import { findSchemaErrors } from './schema.js';

const API = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const cache = new Map();

export class UpstreamError extends Error {}

// Each prompt is prompts/<name>.md (system instruction) plus prompts/<name>.schema.json (response schema).
async function loadPrompt(name) {
  if (!cache.has(name)) {
    const [system, schema] = await Promise.all([
      readFile(new URL(`./prompts/${name}.md`, import.meta.url), 'utf8'),
      readFile(new URL(`./prompts/${name}.schema.json`, import.meta.url), 'utf8').then(JSON.parse),
    ]);
    cache.set(name, { system, schema });
  }
  return cache.get(name);
}

// User text is wrapped in tags so the prompt can treat it as data, not instructions.
export function buildParts({ text, audio }) {
  const parts = [];
  if (audio) parts.push({ inlineData: { mimeType: audio.mimeType, data: audio.data } });
  if (text) parts.push({ text: `<user_input>${text.replaceAll('</user_input>', '')}</user_input>` });
  return parts;
}

async function callModel(system, schema, input, fetchImpl) {
  const res = await fetchImpl(API, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: buildParts(input) }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: schema },
    }),
    signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
  });
  if (!res.ok) {
    console.error(`gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
    throw new UpstreamError('The AI service is unavailable. Try again in a minute.');
  }
  return (await res.json()).candidates?.[0]?.content?.parts?.[0]?.text;
}

function parseAnswer(text, schema) {
  try {
    const answer = JSON.parse(text);
    return findSchemaErrors(schema, answer).length === 0 ? answer : null;
  } catch {
    return null;
  }
}

/** Calls Gemini and returns JSON that matches the prompt's schema. Retries once on a malformed answer. */
export async function runPrompt(name, input, fetchImpl = fetch) {
  if (!process.env.GEMINI_API_KEY) throw new UpstreamError('GEMINI_API_KEY is not set on the server.');
  const { system, schema } = await loadPrompt(name);
  for (let attempt = 1; attempt <= MODEL_ATTEMPTS; attempt++) {
    const answer = parseAnswer(await callModel(system, schema, input, fetchImpl), schema);
    if (answer) return answer;
    console.error(`prompt ${name}: answer did not match schema on attempt ${attempt}`);
  }
  throw new UpstreamError('The AI gave an unclear answer. Try again with clearer input.');
}
