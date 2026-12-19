import { parseFiles } from './lib/items.js';

const SAMPLE_FILES = ['journal.txt', 'calendar.ics', 'expenses.csv', 'project-log.txt', 'retro.txt'];
const GROUP_TITLES = { patterns: 'Patterns', turningPoints: 'Turning points', blindSpots: 'Blind spots: said vs did' };
const $ = (id) => document.getElementById(id);
const state = { items: [], findings: [], promises: [], source: null };
const SOURCE_NAMES = { journal: 'journal notes', retro: 'retro notes', calendar: 'calendar events', expense: 'expenses', log: 'project log entries' };
// Pre-ticks records that usually should not go into a public story: health, money trouble, close relationships.
const SENSITIVE = /\b(therap\w*|doctor|hospital|clinic|dengue|fever|ill|sick|health|anxious|panic|scared|loan|debt|withdrawal|salary|breakup|divorce)\b/i;

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

const whose = () => document.querySelector('input[name="whose"]:checked').value;
const byId = (id) => state.items.find((i) => i.id === id);

async function api(action, extra) {
  const res = await fetch(`/api/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ whose: whose(), items: state.items, findings: state.findings, ...extra }),
  });
  const data = await res.json().catch(() => ({ error: 'The server sent an unreadable reply. Try again.' }));
  if (!res.ok) throw new Error(data.error);
  state.source = data.source;
  return data.result;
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
    target.replaceChildren(el('p', { className: 'error', textContent: err.message || 'No connection. Check the internet and try again.' }));
  } finally {
    button.disabled = false;
    target.removeAttribute('aria-busy');
  }
}

function setItems(items) {
  state.items = items;
  state.findings = [];
  const list = $('items');
  list.replaceChildren(...items.map((item) => {
    return el('li', { textContent: `${item.id}, ${item.date || 'no date'}: ${item.text}` });
  }));
  const counts = Object.entries(SOURCE_NAMES).map(([source, name]) => [items.filter((i) => i.source === source).length, name]).filter(([n]) => n);
  const dates = items.map((i) => i.date).filter(Boolean).sort();
  const span = dates.length ? `, ${dates[0]} to ${dates.at(-1)}` : '';
  $('items-line').textContent = `${items.length} records${span}: ${counts.map(([n, name]) => `${n} ${name}`).join(', ')}.`;
  $('items-summary').textContent = 'see all records';
  $('items-box').hidden = items.length === 0;
  $('analyze').disabled = items.length === 0;
  $('analyze-status').textContent = items.length ? '' : 'No dated records found in those files.';
}

function evidenceList(saidIds, didIds) {
  const row = (id, kind) => {
    const item = byId(id);
    return item && el('li', { className: kind }, [el('b', { textContent: `${kind === 'said' ? 'Said' : 'Did'} ${item.date || ''}: ` }), el('span', { textContent: item.text })]);
  };
  return el('ul', { className: 'evidence', ariaLabel: 'Evidence' }, [...saidIds.map((id) => row(id, 'said')), ...didIds.map((id) => row(id, 'did'))]);
}

function findingCard(finding) {
  const isThin = finding.confidence === 'thin';
  const badges = [
    isThin && el('span', { className: 'badge thin', textContent: 'Thin evidence' }),
    finding.version > 1 && el('span', { className: 'badge version', textContent: `Revised v${finding.version}` }),
  ].filter(Boolean);
  const card = el('article', { className: `finding${isThin ? ' thin' : ''}${finding.group === 'blindSpots' ? ' blind' : ''}` }, [
    el('h4', { textContent: finding.title }),
    badges.length ? el('p', {}, badges) : null,
    el('p', { textContent: finding.observation }),
    evidenceList(finding.saidIds, finding.didIds),
    isThin && finding.thinReason ? el('p', { className: 'hint', textContent: finding.thinReason }) : null,
    finding.changeReason ? el('p', { className: 'hint', textContent: `Changed after you said: "${finding.changeReason}"` }) : null,
    el('p', { className: 'question', textContent: finding.question }),
  ]);
  card.append(challengeForm(finding, card));
  return card;
}

function challengeForm(finding, card) {
  const input = el('input', { maxLength: 1000, id: `obj-${finding.id}` });
  const status = el('p', { className: 'status', role: 'status' });
  const button = el('button', { type: 'submit', className: 'secondary', textContent: 'Push back' });
  const form = el('form', {}, [el('label', { htmlFor: input.id, textContent: 'That is not right because...' }), input, button, status]);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    busy(button, status, async () => {
      const result = await api('challenge', { finding, objection: input.value });
      state.findings = state.findings.map((f) => (f.id === finding.id ? result.finding : f));
      const fresh = findingCard(result.finding);
      card.replaceWith(fresh);
      fresh.querySelector('.question').after(el('p', { className: 'status', role: 'status', textContent: result.decision === 'keep' ? `Kept: ${result.reason}` : `Updated: ${result.reason}` }), sourceLine() || '');
    });
  });
  return form;
}

function renderFindings() {
  const groups = Object.entries(GROUP_TITLES).map(([group, title]) => {
    const cards = state.findings.filter((f) => f.group === group).map(findingCard);
    return el('div', {}, [el('h3', { textContent: title }), ...(cards.length ? cards : [el('p', { className: 'hint', textContent: 'Not enough evidence to say anything here.' })])]);
  });
  $('findings').replaceChildren(sourceLine(), ...groups);
  renderPrivacy();
  ['findings-section', 'ask-section', 'plan-section', 'story-section'].forEach((id) => { $(id).hidden = false; });
  $('findings-h').focus();
}

function renderPrivacy() {
  const cited = new Set(state.findings.flatMap((f) => [...f.saidIds, ...f.didIds]));
  // Calendar and log entries rarely say anything personal, so only written notes and sensitive records are listed.
  const used = state.items.filter((i) => cited.has(i.id) && (i.kind === 'said' || SENSITIVE.test(i.text)));
  used.forEach((i) => { if (SENSITIVE.test(i.text)) i.isPrivate = true; });
  $('private-list').replaceChildren(...used.map((item) => {
    const box = el('input', { type: 'checkbox', checked: item.isPrivate });
    box.addEventListener('change', () => { item.isPrivate = box.checked; });
    return el('li', {}, [el('label', {}, [box, el('span', { textContent: `${item.date || 'no date'}: ${item.text}` })])]);
  }));
}

function analyze() {
  $('analyze').click();
}

async function loadSample() {
  const files = await Promise.all(SAMPLE_FILES.map(async (name) => ({ name, text: await (await fetch(`/sample/${name}`)).text() })));
  setItems(parseFiles(files));
  $('app').scrollIntoView({ behavior: 'smooth' });
  analyze();
}

async function readFiles(fileList) {
  const files = await Promise.all([...fileList].map(async (file) => ({ name: file.name, text: await file.text() })));
  setItems(parseFiles(files));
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
document.querySelectorAll('.open-sample').forEach((b) => b.addEventListener('click', loadSample));

$('analyze').addEventListener('click', () => busy($('analyze'), $('findings'), async () => {
  $('findings-section').hidden = false;
  const result = await api('analyze');
  state.findings = result.findings;
  state.promises = result.promises;
  renderFindings();
}));

function showAnswer(answer) {
  const label = { thin: 'Thin evidence', off_topic: 'Outside your records' }[answer.status];
  $('answer').replaceChildren(
    label ? el('span', { className: 'badge thin', textContent: label }) : null,
    el('div', { className: 'reply' }, [el('img', { src: '/munshi.svg', alt: '' }), el('div', {}, [el('p', { className: 'who', textContent: 'munshi' }), el('p', { textContent: answer.answer })])]),
    evidenceList(answer.saidIds, answer.didIds),
    sourceLine(),
  );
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

$('mic').addEventListener('click', async () => {
  const mic = $('mic');
  if (recorder?.state === 'recording') {
    recorder.stop();
    mic.setAttribute('aria-pressed', 'false');
    mic.textContent = 'Speak (Hindi or English)';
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
      const data = await toBase64(new Blob(chunks, { type: mimeType }));
      busy(mic, $('answer'), async () => showAnswer(await api('ask', { audio: { mimeType, data } })));
    };
    recorder.start();
    mic.setAttribute('aria-pressed', 'true');
    mic.textContent = 'Listening... tap to stop';
  } catch {
    $('answer').replaceChildren(el('p', { className: 'error', textContent: 'The microphone is blocked. Allow it, or type your question.' }));
  }
});

$('plan').addEventListener('click', () => busy($('plan'), $('plan-out'), async () => {
  const result = await api('plan', { promises: state.promises });
  $('plan-out').replaceChildren(
    el('p', { className: 'hint', textContent: result.note }),
    el('ol', {}, result.goals.map((g) => el('li', {}, [el('b', { textContent: g.title }), el('p', { textContent: g.why }), el('p', { textContent: `First step: ${g.firstStep}` })]))),
    sourceLine(),
  );
}));

$('story').addEventListener('click', () => busy($('story'), $('story-out'), async () => {
  const result = await api('story', { audience: $('audience').value });
  const withheld = result.withheldFindings ? `${result.withheldFindings} finding(s) left out because they rest on private records.` : 'Nothing private was used.';
  $('story-out').replaceChildren(
    el('p', { className: 'hint', textContent: withheld }),
    el('article', { className: 'story' }, [el('h3', { textContent: result.title }), el('p', { textContent: result.story })]),
    sourceLine(),
  );
}));
