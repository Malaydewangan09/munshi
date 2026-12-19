import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkinsIcs } from '../public/lib/checkins.js';

const GOAL = { title: 'Keep weekends free', why: 'In 2026, 18 weekends went to clients; you said no five times.', firstStep: 'Add a weekend clause, by 5 Jan.' };

test('makes four quarterly all-day check-ins per goal for the given year', () => {
  const ics = checkinsIcs([GOAL, { ...GOAL, title: 'Save for Goa' }], 2027, new Date('2026-12-19T10:00:00Z'));
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, 8);
  assert.match(ics, /DTSTART;VALUE=DATE:20270315\r\nDTEND;VALUE=DATE:20270316/);
  assert.match(ics, /DTSTART;VALUE=DATE:20271215/);
});

test('escapes commas, semicolons and newlines and folds long lines', () => {
  const ics = checkinsIcs([GOAL], 2027);
  const unfolded = ics.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('clients\\; you said no five times.\\nFirst step: Add a weekend clause\\, by 5 Jan.'));
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, line);
});

test('no goals gives no file', () => {
  assert.equal(checkinsIcs([], 2027), '');
});
