import { readFile } from 'node:fs/promises';
import { extname, normalize } from 'node:path';
import { MAX_BODY_BYTES } from './config.js';
import { SECURITY_HEADERS, isRateLimited } from './security.js';
import { ValidationError, validators } from './validate.js';
import { UpstreamError, runPrompt } from './model.js';
import * as year from './services/year.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const PUBLIC = new URL('./public/', import.meta.url);

class TooLargeError extends Error {}

const readJson = (req) => new Promise((resolve, reject) => {
  let size = 0;
  const chunks = [];
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX_BODY_BYTES) { reject(new TooLargeError('Request body is too large.')); req.destroy(); }
    else chunks.push(c);
  });
  req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')); } catch { reject(new ValidationError('Request body is not valid JSON.')); } });
  req.on('error', reject);
});

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': type, 'cache-control': type.startsWith('application/json') ? 'no-store' : 'public, max-age=300' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

const API_ROUTE = /^\/api\/(analyze|ask|challenge|plan|story)$/;
const ACTIONS = new Set(['analyze', 'ask', 'challenge', 'plan', 'story']);

// Vercel may hand the dynamic route segment over as ?action= instead of in the path.
function findAction(url) {
  const { pathname, searchParams } = new URL(url, 'http://local');
  const action = pathname.match(API_ROUTE)?.[1] || searchParams.get('action');
  return { pathname, action: ACTIONS.has(action) ? action : null };
}

async function handleApi(action, req, res, deps) {
  const ip = req.headers['x-forwarded-for']?.split(',')[0] || req.socket.remoteAddress;
  if (isRateLimited(ip)) return send(res, 429, { error: 'Too many requests. Wait a minute and try again.' });
  const input = validators[action](await readJson(req));
  const source = {};
  const run = (name, prompt) => deps.runPrompt(name, prompt, fetch, (info) => Object.assign(source, info));
  const result = await year[action](input, run);
  return send(res, 200, { result, source });
}

async function serveStatic(req, res) {
  const path = normalize(req.url === '/' ? '/index.html' : decodeURIComponent(req.url.split('?')[0]));
  if (path.includes('..')) return send(res, 400, { error: 'Bad path.' });
  const file = await readFile(new URL(`.${path}`, PUBLIC));
  return send(res, 200, file, TYPES[extname(path)] || 'application/octet-stream');
}

function sendError(res, err) {
  if (err.code === 'ENOENT' || err.code === 'EISDIR') return send(res, 404, { error: 'Not found.' });
  if (err instanceof ValidationError) return send(res, 400, { error: err.message });
  if (err instanceof TooLargeError) return send(res, 413, { error: err.message });
  if (err instanceof UpstreamError || err instanceof year.PrivacyError) return send(res, 502, { error: err.message });
  console.error(err);
  return send(res, 500, { error: 'Something went wrong on our side. Try again.' });
}

export async function handle(req, res, deps = { runPrompt }) {
  try {
    const { pathname: path, action } = findAction(req.url);
    if (req.method === 'POST' && action) return await handleApi(action, req, res, deps);
    if (path.startsWith('/api/')) return send(res, 404, { error: 'Unknown action.' });
    if (req.method === 'GET' && req.url === '/healthz') return send(res, 200, { ok: true });
    if (req.method === 'GET') return await serveStatic(req, res);
    return send(res, 405, { error: 'Method not allowed.' });
  } catch (err) {
    return sendError(res, err);
  }
}
