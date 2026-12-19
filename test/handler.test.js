import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { handle } from '../handler.js';

async function call(path, { method = 'GET', body, runPrompt = async () => ({ status: 'ok' }) } = {}) {
  const server = http.createServer((req, res) => handle(req, res, { runPrompt }));
  await new Promise((r) => server.listen(0, r));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, body });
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
