import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { handle } from '../handler.js';
import { sessionCookie } from '../auth.js';

const ENV = { DEMO_USER: 'admin', DEMO_PASSWORD: 'admin', SESSION_SECRET: 'test-secret' };
const SIGNED_IN = sessionCookie(ENV).split(';')[0];

async function call(path, { method = 'GET', body, runPrompt = async () => ({ status: 'ok' }), cookie = SIGNED_IN } = {}) {
  const server = http.createServer((req, res) => handle(req, res, { runPrompt, env: ENV }));
  await new Promise((r) => server.listen(0, r));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, body, headers: cookie ? { cookie } : {} });
    return { status: res.status, headers: res.headers, json: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() };
  } finally {
    server.close();
  }
}

test('serves the page with security headers', async () => {
  const res = await call('/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
});

test('blocks path traversal', async () => {
  const res = await call('/..%2fserver.js');
  assert.ok([400, 404].includes(res.status));
});

const VALID = { whose: 'me', items: [{ id: 'j-1', source: 'journal', date: '2026-01-02', text: 'No weekends.' }] };
const post = (path, body, runPrompt) => call(path, { method: 'POST', body: JSON.stringify(body), runPrompt });

test('rejects an unknown action', async () => {
  assert.equal((await post('/api/delete', VALID)).status, 404);
});

test('rejects a request with no items', async () => {
  assert.equal((await post('/api/analyze', { whose: 'me', items: [] })).status, 400);
});

test('rejects items with malformed ids or dates', async () => {
  assert.equal((await post('/api/analyze', { whose: 'me', items: [{ id: '../x', source: 'journal', date: null, text: 'x' }] })).status, 400);
  assert.equal((await post('/api/analyze', { whose: 'me', items: [{ id: 'j-1', source: 'journal', date: 'March', text: 'x' }] })).status, 400);
});

test('rejects malformed JSON', async () => {
  assert.equal((await call('/api/analyze', { method: 'POST', body: '{nope' })).status, 400);
});

test('a JSON body that is not an object is a 400, not a crash', async () => {
  for (const body of ['null', '[]', '7']) assert.equal((await call('/api/ask', { method: 'POST', body })).status, 400, body);
  assert.equal((await call('/api/login', { method: 'POST', body: 'null', cookie: null })).status, 400);
});

test('research needs a goal title', async () => {
  assert.equal((await call('/api/research', { method: 'POST', body: JSON.stringify({ whose: 'me', goal: {} }) })).status, 400);
});

test('rejects a story without a known audience', async () => {
  assert.equal((await post('/api/story', { ...VALID, audience: 'everyone' })).status, 400);
});

test('analyze returns checked findings for a valid request', async () => {
  const runPrompt = async () => ({ patterns: [{ title: 't', observation: 'o', question: 'q', saidIds: ['j-1'], didIds: [], confidence: 'solid' }], turningPoints: [], blindSpots: [], promises: [] });
  const res = await post('/api/analyze', VALID, runPrompt);
  assert.equal(res.status, 200);
  assert.equal(res.json.result.findings[0].id, 'p-1');
});

test('hides internal errors from the client', async () => {
  const res = await post('/api/analyze', VALID, async () => { throw new Error('db password leaked'); });
  assert.equal(res.status, 500);
  assert.doesNotMatch(res.json.error, /password/);
});

test('accepts the action as a query parameter, as Vercel sometimes passes it', async () => {
  const runPrompt = async () => ({ patterns: [], turningPoints: [], blindSpots: [], promises: [] });
  assert.equal((await post('/api/[action]?action=analyze', VALID, runPrompt)).status, 200);
  assert.equal((await post('/api/[action]?action=delete', VALID, runPrompt)).status, 404);
});

test('the api refuses requests without a session', async () => {
  const res = await call('/api/analyze', { method: 'POST', body: JSON.stringify(VALID), cookie: '' });
  assert.equal(res.status, 401);
});

test('a forged or expired session cookie is refused', async () => {
  const forged = `munshi_session=${Date.now() + 1e6}.not-the-signature`;
  assert.equal((await call('/api/analyze', { method: 'POST', body: JSON.stringify(VALID), cookie: forged })).status, 401);
  const expired = sessionCookie(ENV, Date.now() - 13 * 3_600_000).split(';')[0];
  assert.equal((await call('/api/analyze', { method: 'POST', body: JSON.stringify(VALID), cookie: expired })).status, 401);
});

test('login sets an httponly session cookie only for the right password', async () => {
  const wrong = await call('/api/login', { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'nope' }), cookie: '' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get('set-cookie'), null);
  const right = await call('/api/login', { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'admin' }), cookie: '' });
  assert.equal(right.status, 200);
  assert.match(right.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/);
});
