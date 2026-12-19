// Shared by the browser and the server: turns uploaded files into dated items with stable ids.

export const SOURCES = Object.freeze({
  journal: { prefix: 'j', kind: 'said' },
  promise: { prefix: 'v', kind: 'said' },
  retro: { prefix: 'r', kind: 'said' },
  calendar: { prefix: 'c', kind: 'did' },
  expense: { prefix: 'e', kind: 'did' },
  log: { prefix: 'l', kind: 'did' },
  told: { prefix: 'w', kind: 'said' },
  recalled: { prefix: 'm', kind: 'did' },
});
export const MAX_ITEMS = 500;
// Name of the file the page builds from the promise box.
export const PROMISES_FILE = 'munshi-promises.txt';
export const MAX_ITEM_CHARS = 300;
const NOT_SPEND = /saving|transfer|investment/i;
const DATED_LINE = /^#*\s*(\d{4}-\d{2}-\d{2})\s*[:\-]?\s*(.*)$/;

export function detectSource(fileName) {
  const name = fileName.toLowerCase();
  if (name.endsWith('.ics')) return 'calendar';
  if (name.endsWith('.csv')) return 'expense';
  if (name === PROMISES_FILE) return 'promise';
  if (name.includes('retro')) return 'retro';
  if (name.includes('log')) return 'log';
  return 'journal';
}

function splitCsvLine(line) {
  const cells = [];
  let cell = '';
  let isQuoted = false;
  for (const char of line) {
    if (char === '"') isQuoted = !isQuoted;
    else if (char === ',' && !isQuoted) { cells.push(cell.trim()); cell = ''; }
    else cell += char;
  }
  return [...cells, cell.trim()];
}

function parseCsvRows(text) {
  const [header, ...rows] = text.trim().split(/\r?\n/);
  const columns = splitCsvLine(header).map((c) => c.toLowerCase());
  const find = (...names) => columns.findIndex((c) => names.some((n) => c.includes(n)));
  const at = { date: find('date'), text: find('description', 'merchant', 'narration', 'details', 'activity'), amount: find('amount', 'debit'), category: find('category') };
  return rows.filter(Boolean).map((row) => {
    const cells = splitCsvLine(row);
    const amount = Number(cells[at.amount]);
    const label = [cells[at.text], cells[at.category] && `(${cells[at.category]})`].filter(Boolean).join(' ');
    const isSpend = Number.isFinite(amount) && amount > 0 && !NOT_SPEND.test(cells[at.category] || '');
    return { date: cells[at.date]?.slice(0, 10) || null, label, amount: Number.isFinite(amount) ? amount : null, isSpend };
  });
}

// Repeated rows in the same month (21 food orders) become one item with a count and total.
function parseCsv(text) {
  const groups = new Map();
  for (const row of parseCsvRows(text)) {
    const key = `${row.date?.slice(0, 7)}|${row.label}`;
    if (!groups.has(key)) groups.set(key, { ...row, count: 0, total: 0 });
    const group = groups.get(key);
    group.count += 1;
    group.total += row.amount || 0;
  }
  return [...groups.values()].map((g) => {
    const money = g.amount === null ? '' : `Rs ${g.total}`;
    const text = g.count > 1 ? `${g.label}: ${g.count} entries, ${money}` : `${g.label}${money && `: ${money}`}`;
    return { date: g.date, text, amount: g.isSpend ? g.total : null };
  });
}

function parseIcs(text) {
  return text.split('BEGIN:VEVENT').slice(1).map((block) => {
    const start = block.match(/DTSTART[^:]*:(\d{4})(\d{2})(\d{2})/);
    const summary = block.match(/SUMMARY[^:]*:(.*)/)?.[1]?.trim() || 'Untitled event';
    return { date: start ? `${start[1]}-${start[2]}-${start[3]}` : null, text: summary, amount: null };
  });
}

function parseDatedText(text) {
  const entries = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const dated = line.match(DATED_LINE);
    if (dated) entries.push({ date: dated[1], text: dated[2], amount: null });
    else if (entries.length) entries.at(-1).text += ` ${line}`;
    else entries.push({ date: null, text: line, amount: null });
  }
  return entries;
}

const PARSERS = { calendar: parseIcs, expense: parseCsv };

/** Parses files into items. Ids are per source and stable for the same input: j-1, c-12. Capped at MAX_ITEMS. */
export function parseFiles(files) {
  const counters = {};
  return files.flatMap(({ name, text }) => {
    const source = detectSource(name);
    const parse = PARSERS[source] || parseDatedText;
    return parse(text).map((entry) => {
      counters[source] = (counters[source] || 0) + 1;
      const { prefix, kind } = SOURCES[source];
      return { id: `${prefix}-${counters[source]}`, source, kind, date: entry.date, text: entry.text.slice(0, MAX_ITEM_CHARS), amount: entry.amount, isPrivate: false };
    });
  }).slice(0, MAX_ITEMS);
}

/** Turns records from the talk prompt ({ kind, date, text }) into items with stable ids: w-1 for said, m-1 for did. */
export function toldItems(records) {
  const counters = {};
  return records.map(({ kind, date, text }) => {
    const source = kind === 'said' ? 'told' : 'recalled';
    counters[source] = (counters[source] || 0) + 1;
    return { id: `${SOURCES[source].prefix}-${counters[source]}`, source, kind, date, text: text.slice(0, MAX_ITEM_CHARS), amount: null, isPrivate: false };
  });
}

const isWeekend = (date) => [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay());

/** Per-month counts the model gets as facts, so "thin evidence" rests on numbers, not on the model's feeling. */
export function monthStats(items) {
  const months = {};
  for (const item of items.filter((i) => i.date)) {
    const month = item.date.slice(0, 7);
    const stats = (months[month] ||= { month, items: 0, said: 0, events: 0, weekendEvents: 0, spend: 0 });
    stats.items += 1;
    if (item.kind === 'said') stats.said += 1;
    if (item.source === 'calendar') { stats.events += 1; if (isWeekend(item.date)) stats.weekendEvents += 1; }
    if (item.amount) stats.spend += item.amount;
  }
  return Object.values(months).sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Months ranked by load: weekend events, all events and spend, each scaled to the busiest month so no one measure dominates.
 * Returns month keys (YYYY-MM), heaviest first. Months with no calendar or spend records are never picked.
 */
export function heaviestMonths(stats, count = 2) {
  const max = (key) => Math.max(1, ...stats.map((m) => m[key]));
  const scale = { weekendEvents: max('weekendEvents'), events: max('events'), spend: max('spend') };
  return stats
    .map((m) => ({ month: m.month, load: m.weekendEvents / scale.weekendEvents + m.events / scale.events + m.spend / scale.spend }))
    .filter((m) => m.load > 0)
    .sort((a, b) => b.load - a.load)
    .slice(0, count)
    .map((m) => m.month);
}
