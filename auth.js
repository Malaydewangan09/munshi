import { createHmac, timingSafeEqual } from 'node:crypto';
import { SESSION_HOURS } from './config.js';

const COOKIE = 'munshi_session';
const COOKIE_FLAGS = 'HttpOnly; Secure; SameSite=Strict; Path=/';

export class AuthError extends Error {}

const sign = (value, secret) => createHmac('sha256', secret).update(value).digest('base64url');

function isSame(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

function requireSetup(env) {
  if (!env.DEMO_USER || !env.DEMO_PASSWORD || !env.SESSION_SECRET) {
    throw new AuthError('Login is not set up on the server. Set DEMO_USER, DEMO_PASSWORD and SESSION_SECRET.');
  }
}

/** Compares in constant time. Throws AuthError when the server has no credentials configured. */
export function isValidLogin({ username, password } = {}, env = process.env) {
  requireSetup(env);
  return isSame(username ?? '', env.DEMO_USER) && isSame(password ?? '', env.DEMO_PASSWORD);
}

/** A signed, expiring session cookie. Nothing is stored on the server. */
export function sessionCookie(env = process.env, now = Date.now()) {
  requireSetup(env);
  const expires = String(now + SESSION_HOURS * 3_600_000);
  return `${COOKIE}=${expires}.${sign(expires, env.SESSION_SECRET)}; ${COOKIE_FLAGS}; Max-Age=${SESSION_HOURS * 3600}`;
}

export const clearedCookie = `${COOKIE}=; ${COOKIE_FLAGS}; Max-Age=0`;

export function hasSession(cookieHeader = '', env = process.env, now = Date.now()) {
  if (!env.SESSION_SECRET) return false;
  const raw = cookieHeader.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
  const [expires, signature] = (raw?.slice(COOKIE.length + 1) ?? '').split('.');
  return Boolean(expires && signature) && isSame(signature, sign(expires, env.SESSION_SECRET)) && Number(expires) > now;
}
