import { MAX_EVIDENCE_IDS, MAX_RESEARCH_OPTIONS, MAX_RESEARCH_SOURCES, MAX_TALK_RECORDS } from '../config.js';
import { MAX_ITEM_CHARS, monthStats } from '../public/lib/items.js';

export const GROUPS = Object.freeze({ patterns: 'p', turningPoints: 't', blindSpots: 'b' });
const MIN_SOLID_IDS = 2;
const MAX_GOALS = 5;
const LEAK_WINDOW_WORDS = 4;

export class PrivacyError extends Error {}

// One line per item keeps a full year inside small model context and rate limits.
export const toModelItem = ({ id, source, kind, date, text }) => `${id} | ${date || 'undated'} | ${kind} | ${source} | ${text}`;
const payload = (data) => ({ text: JSON.stringify(data) });

/** Keeps only cited ids that exist, then downgrades weakly supported findings. Returns null when nothing valid is cited. */
export function checkEvidence(finding, knownIds, group) {
  const known = (ids) => [...new Set(ids)].filter((id) => knownIds.has(id)).slice(0, MAX_EVIDENCE_IDS);
  const saidIds = known(finding.saidIds);
  const didIds = known(finding.didIds);
  if (saidIds.length + didIds.length === 0) return null;
  const checked = { ...finding, saidIds, didIds };
  if (group === 'blindSpots' && (!saidIds.length || !didIds.length)) return { ...checked, confidence: 'thin', thinReason: 'Only one side, said or did, has records.' };
  if (saidIds.length + didIds.length < MIN_SOLID_IDS) return { ...checked, confidence: 'thin', thinReason: checked.thinReason || 'This rests on a single record.' };
  return checked;
}

export async function analyze({ whose, items }, run) {
  const knownIds = new Set(items.map((i) => i.id));
  const result = await run('analyze', payload({ whose, items: items.map(toModelItem), months: monthStats(items) }));
  const findings = Object.entries(GROUPS).flatMap(([group, prefix]) =>
    result[group].map((f) => checkEvidence(f, knownIds, group)).filter(Boolean).map((f, i) => ({ ...f, id: `${prefix}-${i + 1}`, group, version: 1 })));
  const promises = result.promises.filter((p) => knownIds.has(p.saidId));
  return { findings, promises };
}

export async function ask({ whose, items, findings, question, audio }, run) {
  const knownIds = new Set(items.map((i) => i.id));
  const data = { whose, question: question || '(spoken question in the audio)', items: items.map(toModelItem), months: monthStats(items), findings };
  const answer = await run('ask', { ...payload(data), audio });
  const saidIds = answer.saidIds.filter((id) => knownIds.has(id));
  const didIds = answer.didIds.filter((id) => knownIds.has(id));
  const isUnsupported = answer.status === 'answered' && saidIds.length + didIds.length === 0;
  return { ...answer, saidIds, didIds, status: isUnsupported ? 'thin' : answer.status };
}

export async function challenge({ whose, items, finding, objection }, run) {
  const knownIds = new Set(items.map((i) => i.id));
  const cited = new Set([...finding.saidIds, ...finding.didIds]);
  const result = await run('challenge', payload({ whose, finding, objection, items: items.filter((i) => cited.has(i.id)).map(toModelItem) }));
  if (result.decision === 'keep') return { decision: 'keep', reason: result.reason, finding };
  const revised = checkEvidence(result.finding, knownIds, finding.group) || { ...result.finding, saidIds: [], didIds: [], confidence: 'thin', thinReason: 'Based on your correction, not on the records.' };
  return { decision: 'revise', reason: result.reason, finding: { ...revised, id: finding.id, group: finding.group, version: finding.version + 1, changeReason: objection } };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Turns a free account of the year into dated said/did records. Dates outside the review year become null, empty texts are dropped. */
export async function talk({ whose, year, account, audio }, run) {
  const result = await run('talk', { ...payload({ whose, year, account: account || '(spoken account in the audio)' }), audio });
  const records = result.records
    .map((r) => ({ kind: r.kind, date: DATE.test(r.date) && r.date.startsWith(`${year}-`) ? r.date : null, text: r.text.trim().slice(0, MAX_ITEM_CHARS) }))
    .filter((r) => r.text)
    .slice(0, MAX_TALK_RECORDS);
  return { records };
}

export function promiseRecord(promises) {
  const count = (outcome) => promises.filter((p) => p.outcome === outcome).length;
  return { kept: count('kept'), broken: count('broken'), unclear: count('unclear') };
}

export async function plan({ whose, items, findings, promises }, run) {
  const saidIds = new Set(items.filter((i) => i.kind === 'said').map((i) => i.id));
  const record = promiseRecord(promises.filter((p) => saidIds.has(p.saidId)));
  const maxGoals = Math.min(MAX_GOALS, Math.max(1, record.kept));
  const findingIds = new Set(findings.map((f) => f.id));
  const result = await run('plan', payload({ whose, findings, promiseRecord: record, maxGoals }));
  const goals = result.goals.slice(0, maxGoals).map((g) => ({ ...g, findingIds: g.findingIds.filter((id) => findingIds.has(id)) }));
  const total = record.kept + record.broken + record.unclear;
  // Written in code: the counts must match the overview, and a model copies numbers from its prompt example.
  const note = `You kept ${record.kept} of ${total} promises this year, so this plan has ${goals.length} ${goals.length === 1 ? 'goal' : 'goals'}.`;
  return { goals, note, promiseRecord: record, maxGoals };
}

const words = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);

/** Returns the private item whose id or any run of LEAK_WINDOW_WORDS consecutive words appears in the text, or null. */
export function findLeak(text, privateItems) {
  const haystack = ` ${words(text).join(' ')} `;
  return privateItems.find((item) => {
    if (text.includes(item.id)) return true;
    const w = words(item.text);
    for (let i = 0; i + LEAK_WINDOW_WORDS <= w.length; i++) {
      if (haystack.includes(` ${w.slice(i, i + LEAK_WINDOW_WORDS).join(' ')} `)) return true;
    }
    return false;
  }) || null;
}

/** Private items and any finding that cites one never reach the model. The output is scanned again before it is returned. */
export async function story({ whose, items, findings, audience }, run) {
  const privateItems = items.filter((i) => i.isPrivate);
  const privateIds = new Set(privateItems.map((i) => i.id));
  const shareableFindings = findings.filter((f) => ![...f.saidIds, ...f.didIds].some((id) => privateIds.has(id)));
  const result = await run('story', payload({ whose, audience, findings: shareableFindings }));
  if (findLeak(`${result.title} ${result.story}`, privateItems)) throw new PrivacyError('The story touched something you marked private, so it was held back. Try again.');
  return { title: plainDashes(result.title), story: plainDashes(result.story), withheldFindings: findings.length - shareableFindings.length };
}

// Models still reach for em and en dashes, which read as machine-written in a story people share.
function plainDashes(text) {
  return text.replace(/\s*[\u2013\u2014]\s*/g, ', ');
}

export const NO_SOURCES = 'I could not find solid sources for this.';

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return null; } };

/**
 * Keeps only options backed by a page the search returned, and always links that page, never the model's URL.
 * A model URL matches a source by exact address or, for redirect links such as Google's, by site name.
 */
export function backedOptions(options, sources) {
  const byUrl = new Map(sources.map((s) => [s.url, s]));
  const bySite = new Map(sources.flatMap((s) => [hostOf(s.url), s.title.replace(/^www\./, '')].map((key) => [key, s])));
  return options
    .map((o) => ({ ...o, source: byUrl.get(o.url) || bySite.get(hostOf(o.url)) }))
    .filter((o) => o.source)
    .slice(0, MAX_RESEARCH_OPTIONS)
    .map((o) => ({ title: o.title, detail: o.detail, url: o.source.url }));
}

/** Looks up concrete first steps for one goal on the live web. Every returned link comes from search metadata. */
export async function research({ whose, goal }, _run, search) {
  const { answer, sources } = await search('research', payload({ whose, goal }));
  const unique = [...new Map(sources.map((s) => [s.url, s])).values()].slice(0, MAX_RESEARCH_SOURCES);
  const options = backedOptions(answer.options, unique);
  return options.length ? { summary: answer.summary, options, sources: unique } : { summary: NO_SOURCES, options: [], sources: unique };
}
