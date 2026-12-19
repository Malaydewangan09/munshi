export const PORT = Number(process.env.PORT) || 8080;
export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
// Groq rate limits are per model, so each model in the list adds free capacity.
// Free-tier quotas decide the order: 120b answers best, Gemini has room for a whole year, 20b allows only 8k tokens a minute.
export const GROQ_PRIMARY_MODEL = 'openai/gpt-oss-120b';
export const GROQ_LAST_RESORT_MODEL = 'openai/gpt-oss-20b';
// Same open model on a second free provider, so one exhausted quota does not stop the app.
export const CEREBRAS_MODEL = 'gpt-oss-120b';
// Groq's compound model runs its own web search; Gemini with Google Search is the fallback.
export const GROQ_SEARCH_MODELS = ['groq/compound', 'compound-beta', 'compound-beta-mini'];
export const MAX_RESEARCH_OPTIONS = 3;
export const MAX_RESEARCH_SOURCES = 6;
export const CACHE_ENTRIES = 200;
// Free tier counts input plus this cap against 8000 tokens a minute.
export const GROQ_MAX_OUTPUT_TOKENS = 2500;
export const GROQ_TRANSCRIBE_MODEL = 'whisper-large-v3';
export const MODEL_TIMEOUT_MS = 25_000;
export const MAX_BODY_BYTES = 6 * 1024 * 1024;
export const MAX_TEXT_CHARS = 2_000;
// Evidence ids kept per side of a finding; the page sends findings back, and the validator holds them to this.
export const MAX_EVIDENCE_IDS = 50;
export const ALLOWED_AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav'];
export const RATE_LIMIT = { windowMs: 60_000, max: 20 };
export const MODEL_ATTEMPTS = 2;

// Groq's free tier asks for short waits on 429. Longer waits skip to the next model instead.
export const MAX_RETRY_WAIT_SECONDS = 5;
export const SESSION_HOURS = 12;
// Free-text account of a year: long enough for a few minutes of speech, short enough for one model call.
export const MAX_TALK_CHARS = 4_000;
export const MAX_TALK_RECORDS = 40;
