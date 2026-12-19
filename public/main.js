import { PROMISES_FILE, heaviestMonths, monthStats, parseFiles, toldItems } from './lib/items.js';
import { cardFacts, drawYearCard } from './lib/yearcard.js';
import { checkinsIcs } from './lib/checkins.js';

const SAMPLE_FILES = ['journal.txt', 'calendar.ics', 'expenses.csv', 'project-log.txt', 'retro.txt'];
const GROUP_TITLES = { patterns: 'Patterns', turningPoints: 'Turning points', blindSpots: 'Blind spots: said vs did' };
const EVIDENCE_SHOWN = 3;
const $ = (id) => document.getElementById(id);
const state = { files: [], isSample: false, items: [], yearMonths: [], findings: [], promises: [], goals: [], source: null, isSignedIn: false, told: [] };
const SOURCE_NAMES = { told: 'intentions from your description', recalled: 'events from your description', promise: 'typed promises', journal: 'journal notes', retro: 'retro notes', calendar: 'calendar events', expense: 'expenses', log: 'project log entries' };
// Pre-ticks records that usually should not go into a public story: health, money trouble, close relationships.
const SENSITIVE = /\b(therap\w*|doctor|hospital|clinic|dengue|fever|ill|sick|health|anxious|panic|scared|loan|debt|withdrawal|salary|breakup|divorce)\b/i;

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

const whose = () => document.querySelector('input[name="whose"]:checked').value;
// Built once per load; findings look up every cited id, so a scan per lookup grows with records times citations.
let itemsById = new Map();
const byId = (id) => itemsById.get(id);

async function api(action, extra) {
  const res = await fetch(`/api/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ whose: whose(), items: state.items, findings: state.findings, ...extra }),
  });
  const data = await res.json().catch(() => ({ error: 'The server sent an unreadable reply. Try again.' }));
  if (res.status === 401) {
    state.isSignedIn = false;
    ensureSignedIn();
  }
  if (!res.ok) throw new Error(data.error);
  state.source = data.source;
  return data.result;
}

// One view at a time. Tabs after "your data" unlock once the year has been analysed.
function showView(view, { shouldFocus = true } = {}) {
  document.querySelectorAll('.view').forEach((section) => { section.hidden = section.dataset.view !== view; });
  document.querySelectorAll('.side-row[data-view]').forEach((tab) => {
    if (tab.dataset.view === view) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });
  $('panes').scrollTop = 0;
  if (shouldFocus) document.querySelector(`.view[data-view="${view}"] h2`).focus();
}

function setLocked(isLocked) {
  document.querySelectorAll('.side-row[data-view]:not([data-view="data"])').forEach((tab) => { tab.disabled = isLocked; });
}

const note = (view, text) => { $(`tab-${view}-note`).textContent = text; };

document.querySelectorAll('.side-row[data-view], [data-go]').forEach((button) => {
  button.addEventListener('click', () => showView(button.dataset.view || button.dataset.go));
});

const LOGIN_LINES = {
  idle: 'Name, please. I keep everyone\'s hisaab, not everyone\'s secrets.',
  named: 'Noted in the register. Now the password.',
  password: 'Not looking. A munshi only reads what you hand him.',
};

let pendingLogin = null;

function showLogin(resolve) {
  const user = el('input', { id: 'login-user', autocomplete: 'username', required: true, maxLength: 100 });
  const pass = el('input', { id: 'login-pass', type: 'password', autocomplete: 'current-password', required: true, maxLength: 100 });
  const status = el('p', { className: 'status', role: 'status' });
  const button = el('button', { type: 'submit', textContent: 'sign the register' });
  const line = el('p', { className: 'login-line', ariaLive: 'polite', textContent: LOGIN_LINES.idle });
  const say = (key) => { line.textContent = LOGIN_LINES[key]; };
  const form = el('form', { className: 'login', id: 'login' }, [
    el('div', { className: 'login-card' }, [
      el('span', { className: 'login-face' }, [el('img', { src: '/munshi.svg', alt: '', width: 84, height: 77 })]),
      line,
      el('h2', { textContent: 'munshi does not open the bahi for strangers.' }),
      el('p', { className: 'hint', textContent: 'Sign the register with the test account given with the submission.' }),
      el('label', { htmlFor: user.id, textContent: 'Username' }), user,
      el('label', { htmlFor: pass.id, textContent: 'Password' }), pass,
      button, status,
    ]),
  ]);
  user.addEventListener('input', () => say(user.value ? 'named' : 'idle'));
  pass.addEventListener('focus', () => { form.classList.add('is-looking-away'); say('password'); });
  pass.addEventListener('blur', () => { form.classList.remove('is-looking-away'); say(user.value ? 'named' : 'idle'); });
  const bring = $('bring-h').closest('section');
  document.querySelectorAll('.view').forEach((section) => { section.hidden = true; });
  bring.before(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    button.disabled = true;
    status.textContent = '';
    try {
      const res = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: user.value, password: pass.value }) });
      const data = await res.json().catch(() => ({ error: 'The server sent an unreadable reply. Try again.' }));
      if (!res.ok) throw new Error(data.error);
      state.isSignedIn = true;
      form.remove();
      showView(state.findings.length ? 'overview' : 'data', { shouldFocus: false });
      resolve();
    } catch (err) {
      status.textContent = err.message || 'No connection. Check the internet and try again.';
      pass.select();
    } finally {
      button.disabled = false;
    }
  });
  return user;
}

/** Resolves once the visitor has a session. Shows the sign-in form inside the app frame when needed. */
function ensureSignedIn({ focus = true } = {}) {
  if (state.isSignedIn) return Promise.resolve();
  if (!pendingLogin) {
    pendingLogin = new Promise((resolve) => {
      const user = showLogin(() => { pendingLogin = null; resolve(); });
      if (focus) {
        $('app').scrollIntoView({ behavior: 'smooth' });
        user.focus({ preventScroll: true });
      }
    });
  }
  return pendingLogin;
}

function sourceLine() {
  const source = state.source;
  if (!source?.model) return null;
  const at = new Date(source.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const text = source.isCached
    ? `Same input as before, so Munshi reused the answer ${source.model} generated at ${at}.`
    : `Generated live by ${source.model} in ${(source.ms / 1000).toFixed(1)}s.`;
  return el('p', { className: 'source', textContent: text });
}

async function busy(button, target, work) {
  button.disabled = true;
  target.replaceChildren(el('p', { className: 'status', textContent: 'Munshi is reading your records...' }));
  target.setAttribute('aria-busy', 'true');
  try {
    await work();
  } catch (err) {
    target.replaceChildren(el('p', { className: 'error', role: 'alert', textContent: err.message || 'No connection. Check the internet and try again.' }));
  } finally {
    button.disabled = false;
    target.removeAttribute('aria-busy');
  }
}

function setItems(items) {
  state.items = items;
  itemsById = new Map(items.map((i) => [i.id, i]));
  const year = String(reviewYear(state.files));
  state.yearMonths = monthStats(items).filter((m) => m.month.startsWith(year));
  state.findings = [];
  const list = $('items');
  list.replaceChildren(...items.map((item) => {
    return el('li', { textContent: `${item.id}, ${item.date || 'no date'}: ${item.text}` });
  }));
  const counts = Object.entries(SOURCE_NAMES).map(([source, name]) => [items.filter((i) => i.source === source).length, name]).filter(([n]) => n);
  const dates = items.map((i) => i.date).filter(Boolean).sort();
  const span = dates.length ? `, ${dates[0]} to ${dates.at(-1)}` : '';
  const origin = state.isSample ? "Meera's year is a made-up sample. Munshi's answers about it are generated live. " : '';
  $('items-line').textContent = `${origin}${items.length} records${span}: ${counts.map(([n, name]) => `${n} ${name}`).join(', ')}.`;
  $('items-summary').textContent = 'see all records';
  $('items-box').hidden = items.length === 0;
  $('analyze').disabled = items.length === 0;
  setLocked(true);
  note('data', items.length ? `${items.length} records loaded` : 'start here');
  $('analyze-status').textContent = items.length || !state.files.length ? '' : 'No dated records found in those files.';
}

function evidenceRow(id, kind) {
  const item = byId(id);
  return item && el('li', { className: kind }, [el('b', { textContent: `${kind === 'said' ? 'Said' : 'Did'} ${item.date || ''}: ` }), el('span', { textContent: item.text })]);
}

function evidenceList(saidIds, didIds) {
  const rows = [...saidIds.map((id) => evidenceRow(id, 'said')), ...didIds.map((id) => evidenceRow(id, 'did'))].filter(Boolean);
  const rest = rows.slice(EVIDENCE_SHOWN);
  const more = rest.length && el('li', { className: 'more' }, [
    el('details', {}, [el('summary', { textContent: `and ${rest.length} more record${rest.length > 1 ? 's' : ''}` }), el('ul', { className: 'evidence' }, rest)]),
  ]);
  return el('ul', { className: 'evidence', ariaLabel: 'Evidence' }, [...rows.slice(0, EVIDENCE_SHOWN), more || null]);
}

// Blind spots lead with the promise against the record, as on the landing ledger.
function versus(finding) {
  const said = byId(finding.saidIds[0]);
  const did = byId(finding.didIds[0]);
  if (!said || !did) return null;
  return el('p', { className: 'versus' }, [el('s', { textContent: said.text }), el('strong', { textContent: did.text })]);
}

function findingCard(finding, isOpen = false) {
  const isThin = finding.confidence === 'thin';
  const isBlind = finding.group === 'blindSpots';
  const badges = [
    isThin && el('span', { className: 'badge thin', textContent: 'Thin evidence' }),
    finding.version > 1 && el('span', { className: 'badge version', textContent: `Revised v${finding.version}` }),
  ].filter(Boolean);
  const card = el('details', { className: `finding${isThin ? ' thin' : ''}${isBlind ? ' blind' : ''}`, open: isOpen }, [
    el('summary', {}, [
      el('h4', { textContent: finding.title }),
      badges.length ? el('p', {}, badges) : null,
      isBlind ? versus(finding) : null,
      el('p', { className: 'observation', textContent: withoutIds(finding.observation) }),
    ]),
    evidenceList(finding.saidIds, finding.didIds),
    isThin && finding.thinReason ? el('p', { className: 'hint', textContent: finding.thinReason }) : null,
    finding.changeReason ? el('p', { className: 'hint', textContent: `Changed after you said: "${finding.changeReason}"` }) : null,
    el('p', { className: 'question', textContent: withoutIds(finding.question) }),
  ]);
  card.append(challengeForm(finding, card));
  return card;
}

// Record ids belong in the evidence list; in a sentence they read like a log line.
const ID_LIST = /\s*\((?:records?\s+)?(?:[a-z]-\d{1,4}(?:\s*(?:,|and|to)\s*)?)+\)/g;
const SEE_IDS = /[,;]?\s*see\s+[a-z]-\d{1,4}(?:\s*(?:,|and|to|-|\u2011|\u2013)\s*[a-z]-\d{1,4})*/g;
const withoutIds = (text) => text.replace(ID_LIST, '').replace(SEE_IDS, '').replace(/\s+([,.)])/g, '$1');

// Options are Tavily search results as returned, so every link is a real page; only http(s) links are rendered.
function safeUrl(url) {
  try {
    const parsed = new URL(url);
    return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

// Search snippets carry markdown and list debris from the source page.
const cleanSnippet = (text) => text.replace(/!?\[[^\]]*\]?\(?[^)\s]*\)?/g, ' ').replace(/[#*_|>]+/g, ' ').replace(/\s+-\s+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^-\s*/, '');

function researchBlock(goal, label = 'do the first step for me') {
  const out = el('div', { className: 'research', ariaLive: 'polite' });
  const button = el('button', { type: 'button', className: 'soft', textContent: label });
  button.addEventListener('click', () => busy(button, out, async () => {
    const result = await api('research', { goal: { title: goal.title, firstStep: goal.firstStep }, items: undefined, findings: undefined });
    const options = result.options.map((o) => {
      const url = safeUrl(o.url);
      return url && el('li', {}, [
        el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, [
          el('span', { className: 'option-site', textContent: new URL(url).hostname.replace(/^www\./, '') }),
          el('b', { textContent: cleanSnippet(o.title) }),
          el('span', { className: 'option-detail', textContent: cleanSnippet(o.detail) }),
        ]),
      ]);
    }).filter(Boolean);
    out.replaceChildren(
      el('p', { className: 'research-label', textContent: 'munshi searched the web just now' }),
      el('p', { className: 'research-summary', textContent: result.summary }),
      options.length ? el('ul', { className: 'options' }, options) : null,
      el('p', { className: 'source', textContent: 'Live results from Tavily. Check prices on the site before you book.' }),
    );
  }));
  return el('div', { className: 'research-wrap' }, [button, out]);
}

function challengeForm(finding, card) {
  const input = el('input', { maxLength: 1000, id: `obj-${finding.id}` });
  const status = el('p', { className: 'status', role: 'status' });
  const button = el('button', { type: 'submit', textContent: 'Push back' });
  const form = el('form', {}, [el('label', { htmlFor: input.id, textContent: 'That is not right because...' }), input, button, status]);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    busy(button, status, async () => {
      const result = await api('challenge', { finding, objection: input.value });
      state.findings = state.findings.map((f) => (f.id === finding.id ? result.finding : f));
      const fresh = findingCard(result.finding, true);
      card.replaceWith(fresh);
      fresh.querySelector('.question').after(el('p', { className: 'status', role: 'status', textContent: result.decision === 'keep' ? `Kept: ${withoutIds(result.reason)}` : `Updated: ${withoutIds(result.reason)}` }), sourceLine() || '');
    });
  });
  return el('details', { className: 'push' }, [el('summary', { textContent: 'push back' }), form]);
}

const LEDGER_CHARS = 90;
const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

// Said vs did, one line per blind spot: the first promise struck through, then what the records show.
function ledger() {
  const rows = state.findings.filter((f) => f.group === 'blindSpots' && f.saidIds.length && f.didIds.length).map((f) => {
    const said = byId(f.saidIds.at(-1));
    return said && el('li', {}, [
      el('span', { className: 'when', textContent: `said ${said.date || ''}` }),
      el('s', { textContent: said.text.length > LEDGER_CHARS ? `${said.text.slice(0, LEDGER_CHARS).trimEnd()}...` : said.text }),
      el('strong', { textContent: f.title }),
    ]);
  }).filter(Boolean);
  return rows.length ? el('div', { className: 'glance-ledger' }, [el('h3', { textContent: 'said vs did' }), el('ul', { className: 'rows' }, rows)]) : null;
}

// Twelve months side by side, computed from the records, with the two heaviest marked.
function monthStrip() {
  const stats = state.yearMonths;
  // Told or typed years have no events or spend to count, so the strip would be empty boxes.
  if (!stats.some((m) => m.events || m.spend)) return null;
  const heavy = new Set(heaviestMonths(stats));
  const months = stats.map((m) => {
    const name = MONTH_NAMES[Number(m.month.slice(5, 7)) - 1];
    const isHeavy = heavy.has(m.month);
    return el('li', { className: isHeavy ? 'glance-month heavy' : 'glance-month', ariaLabel: `${name}: ${m.weekendEvents} weekends with work, ${m.events} events, ${rupees.format(m.spend)} spent${isHeavy ? ', one of the heaviest months' : ''}` }, [
      el('b', { textContent: name }),
      el('strong', { textContent: String(m.weekendEvents) }),
      el('span', { textContent: m.spend > 0 ? `₹${Math.round(m.spend / 1000)}k` : '-' }),
    ]);
  });
  return el('div', { className: 'glance-months' }, [
    el('h3', { textContent: 'weekends worked, month by month' }),
    el('ol', { className: 'glance-grid', ariaLabel: 'Month by month, counted from your records' }, months),
    el('p', { className: 'hint', textContent: 'Counted in code, not by the AI.' }),
  ]);
}

const ASK_SUGGESTIONS = ['Which months drained me most, and why?', 'What did I keep doing that I said I would stop?', 'Where did my money go?'];

function heavyMonthNames() {
  return heaviestMonths(state.yearMonths).map((m) => MONTH_NAMES[Number(m.slice(5, 7)) - 1]);
}

function askSuggestions() {
  const buttons = ASK_SUGGESTIONS.map((question) => {
    const button = el('button', { type: 'button', className: 'ask-chip', textContent: question });
    button.addEventListener('click', () => {
      showView('ask');
      $('question').value = question;
      $('ask-form').requestSubmit($('ask-form').querySelector('button[type="submit"]'));
    });
    return button;
  });
  return el('div', { className: 'ask-chips' }, [el('h3', { textContent: 'ask munshi' }), ...buttons]);
}

// Said-only or did-only years can not show a gap, so the overview says what is missing instead of guessing.
function missingSide(said, did) {
  if (!did) return el('p', { className: 'missing', textContent: 'I have your promises but nothing showing what you did. Add your calendar, or tell me roughly what happened.' });
  if (!said) return el('p', { className: 'missing', textContent: 'I can see what you did but not what you meant to do. Add a journal, or type your promises.' });
  return null;
}

const STAMPS = { kept: 'kept', broken: 'broken', unclear: 'no proof' };
// Typed and told promises carry a filler date (1 January), so only dated sources show one.
const UNDATED_SOURCES = new Set(['promise', 'told', 'recalled']);
const shortText = (text) => (text.length > LEDGER_CHARS ? `${text.slice(0, LEDGER_CHARS).trimEnd()}...` : text);

const RECEIPTS_SHOWN = 6;
const shortDate = (date) => `${Number(date.slice(8, 10))} ${MONTH_NAMES[Number(date.slice(5, 7)) - 1]}`;
const newestFirst = (a, b) => (b.date || '').localeCompare(a.date || '');

// The same promise made several times usually rests on the same records, so it is one line with every date it was said.
function promiseGroups() {
  const groups = new Map();
  for (const p of state.promises) {
    const said = byId(p.saidId);
    if (!said) continue;
    const did = [...new Set(p.didIds || [])].map(byId).filter(Boolean).sort(newestFirst);
    const key = did.length ? `${p.outcome}|${did.map((d) => d.id).join(',')}` : `${p.saidId}|${p.promise}`;
    if (!groups.has(key)) groups.set(key, { outcome: p.outcome, text: p.promise || said.text, said: [], did });
    groups.get(key).said.push(said);
  }
  return [...groups.values()];
}

function saidLine(saidItems) {
  const dated = saidItems.filter((i) => i.date && !UNDATED_SOURCES.has(i.source)).map((i) => shortDate(i.date));
  if (!dated.length) return 'you said it';
  if (saidItems.length === 1) return `said ${dated[0]}`;
  return dated.length === saidItems.length ? `said ${saidItems.length} times: ${dated.join(', ')}` : `said ${saidItems.length} times, first dated ${dated[0]}`;
}

// The bahi: one row per promise, stamped. Opening a row shows its receipts and offers help for next year.
function promiseLedger() {
  const rows = promiseGroups().map((g) => {
    const receipts = g.did.slice(0, RECEIPTS_SHOWN).map((d) => el('li', {}, [el('span', { className: 'when', textContent: d.date ? shortDate(d.date) : 'undated' }), el('span', { textContent: d.text })]));
    return el('li', { className: `bahi-row ${g.outcome}` }, [
      el('details', {}, [
        el('summary', {}, [
          el('span', { className: `stamp ${g.outcome}`, textContent: STAMPS[g.outcome] }),
          el('span', { className: 'bahi-main' }, [
            el(g.outcome === 'broken' ? 's' : 'span', { className: 'bahi-said', textContent: shortText(g.text) }),
            el('span', { className: 'bahi-meta', textContent: saidLine(g.said) }),
          ]),
          el('span', { className: 'bahi-count', textContent: g.did.length ? `${g.did.length} record${g.did.length === 1 ? '' : 's'}` : 'no records' }),
        ]),
        el('div', { className: 'bahi-open' }, [
          receipts.length ? el('ul', { className: 'receipts', ariaLabel: 'Records behind this' }, receipts) : el('p', { className: 'hint', textContent: 'Nothing in your records answers this promise.' }),
          g.did.length > RECEIPTS_SHOWN ? el('p', { className: 'hint', textContent: `and ${g.did.length - RECEIPTS_SHOWN} more in your records` }) : null,
          g.outcome === 'kept' ? null : researchBlock({ title: `How to keep this promise: ${g.text}`.slice(0, 200), firstStep: '' }, 'help me keep it next year'),
        ]),
      ]),
    ]);
  });
  return rows.length ? el('div', { className: 'glance-ledger bahi' }, [el('h3', { textContent: 'the bahi' }), el('ul', { className: 'rows' }, rows)]) : ledger();
}

// Headline numbers come from the analysis result and the records, never from free model text.
function hero() {
  const kept = state.promises.filter((p) => p.outcome === 'kept').length;
  const total = state.promises.length;
  const gap = state.findings.find((f) => f.group === 'blindSpots' && f.saidIds.length && f.didIds.length);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const headline = total ? `${plural(total, 'promise')}. ${kept} kept.` : `${plural(state.findings.length, 'finding')}.`;
  const verdict = gap ? `You said it ${plural(gap.saidIds.length, 'time')}. ${plural(gap.didIds.length, 'record')} ${gap.didIds.length === 1 ? 'disagrees' : 'disagree'}.` : 'Nothing clashes enough to call out.';
  return el('div', { className: 'hero-band' }, [
    el('div', {}, [
      el('p', { className: 'hero-kicker', textContent: "munshi's hisaab" }),
      el('p', { className: 'hero-headline', textContent: headline }),
      el('p', { className: 'hero-verdict', textContent: verdict }),
    ]),
    el('img', { src: '/munshi.svg', alt: '', width: 96, height: 88, className: 'hero-munshi' }),
  ]);
}

function renderOverview() {
  const said = state.items.filter((i) => i.kind === 'said').length;
  const did = state.items.length - said;
  $('overview-h').textContent = state.isSample ? "Meera's year" : whose() === 'team' ? "your team's year" : 'your year';
  $('overview').replaceChildren(...[
    missingSide(said, did),
    hero(),
    el('section', { className: 'glance', ariaLabel: 'Your year at a glance' }, [promiseLedger(), monthStrip()].filter(Boolean)),
    askSuggestions(),
    sourceLine(),
  ].filter(Boolean));
}

function renderFindings() {
  const groups = Object.entries(GROUP_TITLES).map(([group, title]) => {
    const cards = state.findings.filter((f) => f.group === group).map((f) => findingCard(f, f === state.findings[0]));
    return el('div', {}, [el('h3', { textContent: title }), ...(cards.length ? cards : [el('p', { className: 'hint', textContent: 'Not enough evidence to say anything here.' })])]);
  });
  $('findings').replaceChildren(sourceLine(), ...groups);
  renderOverview();
  renderPrivacy();
  setLocked(false);
  const thin = state.findings.filter((f) => f.confidence === 'thin').length;
  note('overview', `${state.items.length} records, ${heavyMonthNames().join(' and ') || 'no heavy months'}`);
  note('findings', `${state.findings.length} findings${thin ? `, ${thin} thin` : ''}`);
  showView('overview');
}

function renderPrivacy() {
  const cited = new Set(state.findings.flatMap((f) => [...f.saidIds, ...f.didIds]));
  // Calendar and log entries rarely say anything personal, so only written notes and sensitive records are listed.
  const used = state.items.filter((i) => cited.has(i.id) && (i.kind === 'said' || SENSITIVE.test(i.text)));
  used.forEach((i) => { if (SENSITIVE.test(i.text)) i.isPrivate = true; });
  const countPrivate = () => {
    const n = used.filter((i) => i.isPrivate).length;
    $('private-summary').textContent = `${n} record${n === 1 ? '' : 's'} kept out of the story. Change`;
  };
  $('private-list').replaceChildren(...used.map((item) => {
    const box = el('input', { type: 'checkbox', checked: item.isPrivate });
    box.addEventListener('change', () => { item.isPrivate = box.checked; countPrivate(); });
    return el('li', {}, [el('label', {}, [box, el('span', { className: 'when', textContent: item.date ? shortDate(item.date) : 'undated' }), el('span', { textContent: item.text })])]);
  }));
  countPrivate();
}

function analyze() {
  $('analyze').click();
}

const MAX_TYPED_PROMISES = 20;

// Typed promises have no date of their own, so they are filed on 1 January of the year under review.
function promisesFile(year) {
  const lines = $('promises-text').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, MAX_TYPED_PROMISES);
  return lines.length ? [{ name: PROMISES_FILE, text: lines.map((l) => `${year}-01-01: Promised: ${l}`).join('\n') }] : [];
}

function reviewYear(files) {
  const years = files.flatMap((f) => [...f.text.matchAll(/\b(20\d{2})[-/]\d{2}[-/]\d{2}/g)].map((m) => Number(m[1])));
  return years.length ? Math.max(...years) : new Date().getFullYear();
}

function rebuildItems() {
  setItems([...parseFiles([...promisesFile(reviewYear(state.files)), ...state.files]), ...toldItems(state.told)]);
}

async function loadSample() {
  await ensureSignedIn();
  state.isSample = true;
  state.files = await Promise.all(SAMPLE_FILES.map(async (name) => ({ name, text: await (await fetch(`/sample/${name}`)).text() })));
  rebuildItems();
  $('app').scrollIntoView({ behavior: 'smooth' });
  analyze();
}

async function readFiles(fileList) {
  await ensureSignedIn();
  state.isSample = false;
  state.files = await Promise.all([...fileList].map(async (file) => ({ name: file.name, text: await file.text() })));
  rebuildItems();
  if (state.items.length) analyze();
}

$('files').addEventListener('change', (e) => readFiles(e.target.files));
$('drop').addEventListener('dragover', (e) => { e.preventDefault(); $('drop').classList.add('over'); });
$('drop').addEventListener('dragleave', () => $('drop').classList.remove('over'));
$('drop').addEventListener('drop', (e) => {
  e.preventDefault();
  $('drop').classList.remove('over');
  readFiles(e.dataTransfer.files);
});
$('sample').addEventListener('click', loadSample);

const TYPING_PAUSE_MS = 300;
let promisesTimer = null;
// Re-parsing every file on each keystroke is wasted work; wait for a pause in typing.
$('promises-text').addEventListener('input', () => {
  clearTimeout(promisesTimer);
  promisesTimer = setTimeout(() => { if (!state.findings.length) rebuildItems(); }, TYPING_PAUSE_MS);
});

$('analyze').addEventListener('click', () => busy($('analyze'), $('analyze-status'), async () => {
  rebuildItems();
  const result = await api('analyze');
  state.findings = result.findings;
  state.promises = result.promises;
  renderFindings();
}));

function showAnswer(answer) {
  const label = { thin: 'Thin evidence', off_topic: 'Outside your records' }[answer.status];
  $('answer').replaceChildren(...[
    label ? el('span', { className: 'badge thin', textContent: label }) : null,
    el('div', { className: 'reply' }, [el('img', { src: '/munshi.svg', alt: '' }), el('div', {}, [el('p', { className: 'who', textContent: 'munshi' }), el('p', { textContent: withoutIds(answer.answer) })])]),
    evidenceList(answer.saidIds, answer.didIds),
    sourceLine(),
  ].filter(Boolean));
}

$('ask-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const question = $('question').value.trim();
  if (question) busy(e.submitter, $('answer'), async () => showAnswer(await api('ask', { question })));
});

let recorder = null;
const toBase64 = (blob) => new Promise((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(',')[1]);
  reader.readAsDataURL(blob);
});

const MIC_LABEL = 'Speak (Hindi or English)';

/** Toggles recording on a mic button. When stopped, onAudio receives { mimeType, data } with base64 data. */
function toggleRecording(button, statusTarget, onAudio) {
  return async () => {
    if (recorder?.state === 'recording') {
      recorder.stop();
      button.setAttribute('aria-pressed', 'false');
      button.textContent = MIC_LABEL;
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => chunks.push(ev.data);
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const mimeType = recorder.mimeType.split(';')[0];
        onAudio({ mimeType, data: await toBase64(new Blob(chunks, { type: mimeType })) });
      };
      recorder.start();
      button.setAttribute('aria-pressed', 'true');
      button.textContent = 'Listening... tap to stop';
    } catch {
      statusTarget.replaceChildren(el('p', { className: 'error', textContent: 'The microphone is blocked. Allow it, or type instead.' }));
    }
  };
}

$('mic').addEventListener('click', toggleRecording($('mic'), $('answer'), (audio) => busy($('mic'), $('answer'), async () => showAnswer(await api('ask', { audio })))));

// A question typed into the talk box is the most common slip, so it gets its own hint.
function emptyTalkHint(account = '') {
  return account.trim().endsWith('?')
    ? 'That reads like a question. First tell Munshi what happened this year: promises, busy months, money, habits. Then ask it in the ask tab.'
    : 'Munshi could not find anything dated or specific in that. Try naming a few months or numbers.';
}

// Talk: a free account of the year, typed or spoken, becomes dated said/did records the rest of the app can check.
async function tell(button, extra) {
  await ensureSignedIn();
  await busy(button, $('talk-status'), async () => {
    const { records } = await api('talk', { year: reviewYear(state.files), ...extra });
    state.told = records;
    rebuildItems();
    $('talk-status').replaceChildren(el('p', { className: 'hint', textContent: records.length
      ? `Munshi turned your description into ${records.length} records. They are generated from what you said, not from files.`
      : emptyTalkHint(extra.account) }));
    if (records.length) analyze();
  });
}

$('talk-go').addEventListener('click', () => {
  const account = $('talk-text').value.trim();
  if (account) tell($('talk-go'), { account });
});
$('talk-mic').addEventListener('click', toggleRecording($('talk-mic'), $('talk-status'), (audio) => tell($('talk-mic'), { audio })));

$('plan').addEventListener('click', () => busy($('plan'), $('plan-out'), async () => {
  // The plan only reads promises, so it sends the said records instead of the whole year.
  const saidItems = state.items.filter((i) => i.kind === 'said');
  const result = await api('plan', { promises: state.promises, items: saidItems.length ? saidItems : state.items });
  $('plan-out').replaceChildren(
    el('p', { className: 'hint', textContent: result.note }),
    el('ol', { className: 'goals-list' }, result.goals.map((g) => el('li', { className: 'goal-card' }, [el('h3', { textContent: g.title }), el('p', { className: 'goal-why', textContent: withoutIds(g.why) }), el('p', { className: 'goal-step' }, [el('b', { textContent: 'first step ' }), withoutIds(g.firstStep)]), researchBlock(g)]))),
    sourceLine(),
  );
  state.goals = result.goals;
  $('plan').textContent = 'write it again';
  note('plan', `${result.goals.length} goal${result.goals.length === 1 ? '' : 's'} ready`);
  $('checkins').hidden = result.goals.length === 0;
}));

// The check-ins land in the year after the latest record, so a review of 2026 schedules 2027.
const nextYear = () => Math.max(new Date().getFullYear(), ...state.items.map((i) => Number(i.date?.slice(0, 4)) || 0)) + 1;

$('checkins').addEventListener('click', () => {
  const year = nextYear();
  const blob = new Blob([checkinsIcs(state.goals, year)], { type: 'text/calendar' });
  const link = el('a', { href: URL.createObjectURL(blob), download: `munshi-checkins-${year}.ics` });
  link.click();
  URL.revokeObjectURL(link.href);
  $('checkins-note').hidden = false;
  $('checkins-note').textContent = `Downloaded ${state.goals.length * 4} check-ins for ${year}: 15 March, June, September and December. Open the file to add them to Google Calendar, Apple Calendar or Outlook.`;
});

function shareRow(text) {
  const status = el('span', { className: 'hint', role: 'status' });
  const copy = el('button', { type: 'button', textContent: 'copy the story' });
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = 'Copied.';
    } catch {
      status.textContent = 'Copy is blocked here. Select the text instead.';
    }
  });
  const share = navigator.share && el('button', { type: 'button', className: 'soft', textContent: 'share' });
  share?.addEventListener('click', () => navigator.share({ text }).catch(() => {}));
  return el('div', { className: 'row share-row' }, [copy, share, status]);
}

const loadImage = (src) => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = src; });

// Drawn from numbers already on the page and the private-filtered story, so it needs no model call.
async function yearCard(story) {
  const heading = $('overview-h').textContent;
  const facts = cardFacts({ name: heading.charAt(0).toUpperCase() + heading.slice(1), year: reviewYear(state.files), promises: state.promises, findings: state.findings, items: state.items, months: state.yearMonths, story });
  const [munshi, kites] = await Promise.all([loadImage('/munshi.svg'), loadImage('/px/kites.svg')]);
  const canvas = el('canvas', { className: 'year-card', role: 'img', ariaLabel: `Year card. ${facts.headline.join(' ')} ${facts.verdict} ${facts.storyTitle}` });
  drawYearCard(canvas, facts, { munshi, kites });
  const png = () => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  const save = el('button', { type: 'button', textContent: 'save the card' });
  save.addEventListener('click', async () => {
    const link = el('a', { href: URL.createObjectURL(await png()), download: 'munshi-year-card.png' });
    link.click();
    URL.revokeObjectURL(link.href);
  });
  const canShareFiles = navigator.canShare?.({ files: [new File([''], 'card.png', { type: 'image/png' })] });
  const share = canShareFiles && el('button', { type: 'button', className: 'soft', textContent: 'share the card' });
  share?.addEventListener('click', async () => {
    navigator.share({ files: [new File([await png()], 'munshi-year-card.png', { type: 'image/png' })], title: facts.storyTitle }).catch(() => {});
  });
  return el('div', { className: 'year-card-wrap' }, [el('h3', { textContent: 'your year card' }), canvas, el('div', { className: 'row' }, [save, share])]);
}

$('story').addEventListener('click', () => busy($('story'), $('story-out'), async () => {
  const result = await api('story', { audience: document.querySelector('input[name="audience"]:checked').value });
  const withheld = result.withheldFindings ? `${result.withheldFindings} finding(s) left out because they rest on private records.` : 'Nothing private was used.';
  // The card is extra: if drawing fails, the story itself still shows.
  const card = await yearCard({ title: result.title, text: withoutIds(result.story) }).catch((err) => { console.error('year card', err); return null; });
  $('story-out').replaceChildren(...[
    el('article', { className: 'story' }, [el('h3', { textContent: result.title }), el('p', { textContent: withoutIds(result.story) })]),
    shareRow(`${result.title}\n\n${withoutIds(result.story)}`),
    card,
    el('p', { className: 'hint', textContent: withheld }),
    sourceLine(),
  ].filter(Boolean));
  $('story').textContent = 'write it again';
  note('story', 'story ready');
}));

fetch('/api/session').then((res) => res.json()).then(({ isSignedIn }) => {
  state.isSignedIn = isSignedIn;
  if (!isSignedIn) ensureSignedIn({ focus: false });
}).catch(() => ensureSignedIn({ focus: false }))
  .finally(() => $('app').removeAttribute('aria-busy'));

// The landing page links to /app?sample=1 so one click opens Meera's year.
if (new URLSearchParams(location.search).has('sample')) loadSample();
