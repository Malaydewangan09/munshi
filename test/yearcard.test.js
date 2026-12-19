import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardFacts } from '../public/lib/yearcard.js';

const base = {
  name: "Meera's year",
  year: 2026,
  items: [{ id: 'j-1' }, { id: 'c-1' }, { id: 'j-2', isPrivate: true }],
  promises: [{ saidId: 'j-1', outcome: 'broken' }, { saidId: 'j-2', outcome: 'kept' }],
  findings: [
    { group: 'blindSpots', saidIds: ['j-2'], didIds: ['c-1'] },
    { group: 'blindSpots', saidIds: ['j-1'], didIds: ['c-1'] },
  ],
  months: [{ month: '2026-08', weekendEvents: 3 }, { month: '2026-09', weekendEvents: 7 }],
  story: { title: 'A year of weekends', text: 'Story.' },
};

test('the year card leaves out promises and findings that rest on private records', () => {
  const facts = cardFacts(base);
  assert.deepEqual(facts.headline, ['1 promise.', '0 kept.']);
  assert.equal(facts.verdict, 'You said it 1 time. 1 record disagrees.');
});

test('the year card names the month with the most weekends worked', () => {
  assert.deepEqual(cardFacts(base).month, { name: 'September', weekends: 7 });
});

test('a year with no promises or events still gives a card without made-up numbers', () => {
  const facts = cardFacts({ ...base, promises: [], findings: [], months: [] });
  assert.deepEqual(facts.headline, ['0 findings.']);
  assert.equal(facts.verdict, '');
  assert.equal(facts.month, null);
});
