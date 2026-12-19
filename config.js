export const PORT = Number(process.env.PORT) || 8080;
export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
export const GEMINI_TIMEOUT_MS = 25_000;
export const MAX_BODY_BYTES = 6 * 1024 * 1024;
export const MAX_TEXT_CHARS = 2_000;
export const ALLOWED_AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav'];
export const RATE_LIMIT = { windowMs: 60_000, max: 20 };
export const MODEL_ATTEMPTS = 2;
