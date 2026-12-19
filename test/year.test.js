import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchWeb } from '../search.js';
import { NO_SOURCES, analyze, ask, research, challenge, checkEvidence, findLeak, plan, story, PrivacyError } from '../services/year.js';
import { ITEMS, finding } from './helpers.js';

const known = new Set(ITEMS.map((i) => i.id));
const modelFinding = (saidIds, didIds) => ({ title: 't', observation: 'o', question: 'q', saidIds, didIds, confidence: 'solid' });

test('drops cited ids that are not in the input', () => {
  const checked = checkEvidence(modelFinding(['j-1', 'j-99'], ['c-1', 'c-404']), known, 'patterns');
  assert.deepEqual([checked.saidIds, checked.didIds], [['j-1'], ['c-1']]);
});

test('drops a finding when none of its evidence exists', () => {
  assert.equal(checkEvidence(modelFinding(['j-99'], ['c-404']), known, 'patterns'), null);
});

test('marks a blind spot thin when only one side has records', () => {
  const checked = checkEvidence(modelFinding(['j-1'], []), known, 'blindSpots');
  assert.equal(checked.confidence, 'thin');
});

test('marks a finding thin when it rests on one record, even if the model said solid', () => {
  assert.equal(checkEvidence(modelFinding([], ['c-1']), known, 'patterns').confidence, 'thin');
});

test('analyze returns patterns, turning points and blind spots with stable ids and month counts', async () => {
  const run = async () => ({ patterns: [modelFinding(['j-1'], ['c-1'])], turningPoints: [modelFinding([], ['c-1', 'c-2'])], blindSpots: [modelFinding(['j-1'], ['c-1', 'c-2'])], promises: [{ saidId: 'j-1', outcome: 'broken', didIds: ['c-1'] }, { saidId: 'x-1', outcome: 'kept', didIds: [] }] });
  let sent;
  const result = await analyze({ whose: 'me', items: ITEMS }, async (name, input) => { sent = JSON.parse(input.text); return run(name, input); });
  assert.deepEqual(result.findings.map((f) => f.id), ['p-1', 't-1', 'b-1']);
  assert.equal(result.promises.length, 1);
  assert.equal(sent.months.find((m) => m.month === '2026-09').weekendEvents, 2);
});

test('the example question from the brief reaches the model with month counts', async () => {
  let sent;
  const run = async (_name, input) => { sent = JSON.parse(input.text); return { status: 'answered', answer: 'September.', months: ['2026-09'], saidIds: ['j-1'], didIds: ['c-1'] }; };
  const answer = await ask({ whose: 'me', items: ITEMS, findings: [], question: 'which months drained me most, and why?' }, run);
  assert.equal(sent.question, 'which months drained me most, and why?');
  assert.ok(sent.months.some((m) => m.month === '2026-09'));
  assert.equal(answer.status, 'answered');
});

test('an answer with no real evidence is downgraded to thin', async () => {
  const run = async () => ({ status: 'answered', answer: 'March.', saidIds: ['j-77'], didIds: [] });
  assert.equal((await ask({ whose: 'me', items: ITEMS, findings: [], question: 'q' }, run)).status, 'thin');
});

test('a revised finding keeps its id and gets a new version with the reason', async () => {
  const run = async () => ({ decision: 'revise', reason: 'Illness explains it.', finding: modelFinding(['j-1'], ['c-1']) });
  const result = await challenge({ whose: 'me', items: ITEMS, finding: finding('p-1', 'patterns', ['j-1'], ['c-1']), objection: 'I was sick' }, run);
  assert.deepEqual([result.finding.id, result.finding.version, result.finding.changeReason], ['p-1', 2, 'I was sick']);
});

test('the plan never has more goals than promises kept', async () => {
  const run = async () => ({ goals: Array.from({ length: 6 }, (_, i) => ({ title: `g${i}`, why: 'w', firstStep: 's', findingIds: ['p-1', 'z-9'] })), note: 'n' });
  const items = ['j-1', 'j-2', 'j-3'].map((id) => ({ id, kind: 'said' }));
  const promises = [{ saidId: 'j-1', outcome: 'kept' }, { saidId: 'j-2', outcome: 'kept' }, { saidId: 'j-3', outcome: 'broken' }, { saidId: 'j-99', outcome: 'kept' }, { saidId: 'c-1', outcome: 'kept' }];
  const result = await plan({ whose: 'me', items, findings: [finding('p-1', 'patterns', ['j-1'], ['c-1'])], promises }, run);
  assert.equal(result.goals.length, 2, 'promises not tied to a said record must not raise the cap');
  assert.equal(result.note, 'You kept 2 of 3 promises this year, so this plan has 2 goals.');
  assert.deepEqual(result.goals[0].findingIds, ['p-1']);
});

test('private items and findings that cite them never reach the story prompt', async () => {
  let sent;
  const run = async (_name, input) => { sent = input.text; return { title: 'My year', story: 'I shipped a brand book.' }; };
  const findings = [finding('p-1', 'patterns', ['j-2'], ['c-1']), finding('p-2', 'patterns', ['j-1'], ['c-1'])];
  const result = await story({ whose: 'me', items: ITEMS, findings, audience: 'public' }, run);
  assert.doesNotMatch(sent, /Therapy|j-2|p-1/);
  assert.equal(result.withheldFindings, 1);
});

test('a story that repeats private words is blocked', async () => {
  const run = async () => ({ title: 'My year', story: 'In session two we talked about saying no.' });
  await assert.rejects(story({ whose: 'me', items: ITEMS, findings: [], audience: 'public' }, run), PrivacyError);
});

test('leak check ignores common short overlaps', () => {
  assert.equal(findLeak('I talked about my year.', [ITEMS[1]]), null);
});

test('the story never ships em or en dashes', async () => {
  const run = async () => ({ title: 'A year \u2013 mostly', story: 'I kept going \u2014 then stopped.' });
  const result = await story({ whose: 'me', items: ITEMS, findings: [], audience: 'public' }, run);
  assert.equal(result.title, 'A year, mostly');
  assert.equal(result.story, 'I kept going, then stopped.');
});

test('a finding never carries more evidence ids than the next request accepts', () => {
  const ids = Array.from({ length: 65 }, (_, i) => `c-${i + 1}`);
  const checked = checkEvidence({ saidIds: ['j-1', 'j-1'], didIds: ids }, new Set(['j-1', ...ids]), 'patterns');
  assert.equal(checked.didIds.length, 50);
  assert.deepEqual(checked.saidIds, ['j-1']);
});

test('research shows only real web links from the search, with its summary', async () => {
  const search = async () => ({ answer: 'Koh Tao is best from March to September.', results: [
    { title: 'Koh Tao dive season', url: 'https://example.org/season', content: 'Best months are March to September.' },
    { title: 'Bad link', url: 'javascript:alert(1)', content: 'x' },
  ] });
  const result = await research({ goal: { title: 'Thailand scuba trip', firstStep: 'Pick a month' } }, null, search);
  assert.equal(result.summary, 'Koh Tao is best from March to September.');
  assert.deepEqual(result.options.map((o) => o.url), ['https://example.org/season']);
});

test('research with no results says so instead of guessing', async () => {
  const result = await research({ goal: { title: 'x', firstStep: '' } }, null, async () => ({ answer: 'Go in March.', results: [] }));
  assert.deepEqual(result, { summary: NO_SOURCES, options: [], sources: [] });
});

test('one journal line with several resolutions gives one promise each, with its own text', async () => {
  const run = async () => ({ patterns: [], turningPoints: [], blindSpots: [], promises: [
    { saidId: 'j-1', promise: '  no client work on weekends ', outcome: 'broken', didIds: ['c-1', 'z-9'] },
    { saidId: 'j-1', promise: 'save 15000 a month for Goa', outcome: 'broken', didIds: [] },
  ] });
  const { promises } = await analyze({ whose: 'me', items: ITEMS }, run);
  assert.deepEqual(promises.map((p) => p.promise), ['no client work on weekends', 'save 15000 a month for Goa']);
  assert.deepEqual(promises[0].didIds, ['c-1']);
});

test('the same search is sent to Tavily once', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return { ok: true, json: async () => ({ answer: 'a', results: [] }) }; };
  const env = { TAVILY_API_KEY: 'test' };
  await searchWeb('Koh Tao dive school', fetchImpl, env);
  await searchWeb('koh tao dive school', fetchImpl, env);
  assert.equal(calls, 1);
});
