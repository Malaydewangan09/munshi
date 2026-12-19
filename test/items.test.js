import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heaviestMonths, monthStats, parseFiles } from '../public/lib/items.js';

test('parses journal, calendar and expense files into items with per-source ids', () => {
  const items = parseFiles([
    { name: 'journal.txt', text: '2026-01-02: Resolutions here.\ncontinued line\n2026-02-01: Second.' },
    { name: 'cal.ics', text: 'BEGIN:VEVENT\r\nDTSTART:20260905T110000\r\nSUMMARY:Weekend fix\r\nEND:VEVENT\r\n' },
    { name: 'spend.csv', text: 'date,description,category,amount\n2026-09-03,"Swiggy, dinner",Food,420\n2026-09-05,Goa fund,Savings,15000' },
  ]);
  assert.deepEqual(items.map((i) => i.id), ['j-1', 'j-2', 'c-1', 'e-1', 'e-2']);
  assert.equal(items[0].text, 'Resolutions here. continued line');
  assert.equal(items[2].kind, 'did');
  assert.match(items[3].text, /Swiggy, dinner/);
});

test('savings transfers are not counted as spending', () => {
  const items = parseFiles([{ name: 'spend.csv', text: 'date,description,category,amount\n2026-09-03,Swiggy,Food,420\n2026-09-05,Goa fund,Savings,15000' }]);
  assert.equal(monthStats(items)[0].spend, 420);
});

test('month stats count weekend events and keep sparse months visible', () => {
  const items = parseFiles([
    { name: 'cal.ics', text: 'BEGIN:VEVENT\nDTSTART:20260905T1100\nSUMMARY:Sat\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART:20260907T1100\nSUMMARY:Mon\nEND:VEVENT\n' },
    { name: 'journal.txt', text: '2026-05-20: Slow month.' },
  ]);
  const stats = monthStats(items);
  assert.deepEqual(stats.map((m) => m.month), ['2026-05', '2026-09']);
  assert.equal(stats[0].items, 1);
  assert.equal(stats[1].weekendEvents, 1);
});

test('empty files give no items', () => assert.deepEqual(parseFiles([{ name: 'journal.txt', text: '' }]), []));

test('repeated expense rows in one month merge into one item with count and total', () => {
  const items = parseFiles([{ name: 'spend.csv', text: 'date,description,category,amount\n2026-09-03,Swiggy,Food,400\n2026-09-09,Swiggy,Food,600\n2026-10-01,Swiggy,Food,500' }]);
  assert.equal(items.length, 2);
  assert.match(items[0].text, /2 entries, Rs 1000/);
  assert.equal(monthStats(items)[0].spend, 1000);
});

test('typed promises and photo days get their own sources and kinds', () => {
  const items = parseFiles([
    { name: 'munshi-promises.txt', text: '2026-01-01: Promised: No client work on weekends' },
    { name: 'munshi-photos.txt', text: '2026-03-14: 23 photos taken (Saturday)' },
  ]);
  assert.deepEqual(items.map((i) => [i.id, i.source, i.kind]), [['v-1', 'promise', 'said'], ['g-1', 'photos', 'did']]);
});

test('heaviest months weigh weekend work, events and spend together', () => {
  const stats = [
    { month: '2026-03', weekendEvents: 0, events: 2, spend: 9000 },
    { month: '2026-09', weekendEvents: 7, events: 12, spend: 30000 },
    { month: '2026-10', weekendEvents: 5, events: 11, spend: 20000 },
    { month: '2026-11', weekendEvents: 0, events: 0, spend: 0 },
  ];
  assert.deepEqual(heaviestMonths(stats), ['2026-09', '2026-10']);
  assert.deepEqual(heaviestMonths([{ month: '2026-01', weekendEvents: 0, events: 0, spend: 0 }]), []);
});
