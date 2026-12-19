import { ALLOWED_AUDIO_TYPES, MAX_EVIDENCE_IDS, MAX_TALK_CHARS, MAX_TEXT_CHARS } from './config.js';
import { MAX_ITEMS, MAX_ITEM_CHARS, SOURCES } from './public/lib/items.js';
import { GROUPS } from './services/year.js';

export class ValidationError extends Error {}

const WHOSE = ['me', 'team'];
const AUDIENCES = ['public', 'family', 'self'];
const MAX_FINDINGS = 30;
const ITEM_ID = /^[a-z]-\d{1,4}$/;
const FINDING_ID = /^[ptb]-\d{1,3}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function require(condition, message) {
  if (!condition) throw new ValidationError(message);
}

const isShortText = (value, max = MAX_TEXT_CHARS) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const isIdList = (value) => Array.isArray(value) && value.length <= MAX_EVIDENCE_IDS && value.every((id) => ITEM_ID.test(id));

function cleanItem(item) {
  require(item && ITEM_ID.test(item.id) && SOURCES[item.source], 'Each item needs a valid id and source.');
  require(item.date === null || DATE.test(item.date), `Item ${item.id} has a date that is not YYYY-MM-DD.`);
  require(typeof item.text === 'string' && item.text.length <= MAX_ITEM_CHARS, `Item ${item.id} text must be under ${MAX_ITEM_CHARS} characters.`);
  return { id: item.id, source: item.source, kind: SOURCES[item.source].kind, date: item.date, text: item.text, amount: Number.isFinite(item.amount) ? item.amount : null, isPrivate: item.isPrivate === true };
}

function cleanFinding(f) {
  require(f && FINDING_ID.test(f.id) && GROUPS[f.group], 'Each finding needs a valid id and group.');
  require(['title', 'observation', 'question'].every((k) => isShortText(f[k], 600)), `Finding ${f.id} is missing text.`);
  require(isIdList(f.saidIds) && isIdList(f.didIds), `Finding ${f.id} has invalid evidence ids.`);
  const { id, group, title, observation, question, saidIds, didIds } = f;
  return { id, group, title, observation, question, saidIds, didIds, confidence: f.confidence === 'thin' ? 'thin' : 'solid', thinReason: isShortText(f.thinReason, 600) ? f.thinReason : '', version: Number.isInteger(f.version) ? f.version : 1 };
}

function cleanAudio(audio) {
  if (audio === undefined) return undefined;
  require(audio && ALLOWED_AUDIO_TYPES.includes(audio.mimeType) && typeof audio.data === 'string', 'Audio needs a supported type and base64 data.');
  return { mimeType: audio.mimeType, data: audio.data };
}

/** Validates the shared fields every year request carries and drops unknown fields. */
export function validateYear(body) {
  require(body && typeof body === 'object', 'Request body must be a JSON object.');
  require(WHOSE.includes(body.whose), 'Field "whose" must be "me" or "team".');
  require(Array.isArray(body.items) && body.items.length > 0 && body.items.length <= MAX_ITEMS, `Send between 1 and ${MAX_ITEMS} items.`);
  const findings = body.findings === undefined ? [] : body.findings;
  require(Array.isArray(findings) && findings.length <= MAX_FINDINGS, `Send at most ${MAX_FINDINGS} findings.`);
  return { whose: body.whose, items: body.items.map(cleanItem), findings: findings.map(cleanFinding) };
}

const isReviewYear = (value) => Number.isInteger(value) && value >= 2000 && value <= 2100;

const cleanGoal = (goal) => {
  require(goal && typeof goal === 'object' && isShortText(goal.title, 200), 'Field "goal.title" is required, under 200 characters.');
  const optional = (value) => (isShortText(value, 600) ? value.trim() : '');
  return { title: goal.title.trim(), why: optional(goal.why), firstStep: optional(goal.firstStep) };
};

export const validators = {
  research: (body) => {
    require(WHOSE.includes(body.whose), 'Field "whose" must be "me" or "team".');
    return { whose: body.whose, goal: cleanGoal(body.goal) };
  },
  talk: (body) => {
    require(body && typeof body === 'object', 'Request body must be a JSON object.');
    require(WHOSE.includes(body.whose), 'Field "whose" must be "me" or "team".');
    require(isReviewYear(body.year), 'Field "year" must be a year between 2000 and 2100.');
    const audio = cleanAudio(body.audio);
    require(audio || isShortText(body.account, MAX_TALK_CHARS), `Tell Munshi about your year in text (under ${MAX_TALK_CHARS} characters) or by voice.`);
    return { whose: body.whose, year: body.year, account: audio ? undefined : body.account.trim(), audio };
  },
  analyze: (body) => validateYear(body),
  ask: (body) => {
    const audio = cleanAudio(body.audio);
    require(audio || isShortText(body.question, 500), 'Ask a question in text (under 500 characters) or by voice.');
    return { ...validateYear(body), question: audio ? undefined : body.question.trim(), audio };
  },
  challenge: (body) => {
    require(isShortText(body.objection, 1000), 'Say why the finding is wrong, in under 1000 characters.');
    return { ...validateYear(body), finding: cleanFinding(body.finding), objection: body.objection.trim() };
  },
  plan: (body) => {
    const promises = Array.isArray(body.promises) ? body.promises.slice(0, 200) : [];
    return { ...validateYear(body), promises: promises.filter((p) => ['kept', 'broken', 'unclear'].includes(p?.outcome)).map((p) => ({ saidId: String(p.saidId), outcome: p.outcome })) };
  },
  story: (body) => {
    require(AUDIENCES.includes(body.audience), 'Field "audience" must be "public", "family" or "self".');
    return { ...validateYear(body), audience: body.audience };
  },
};
