import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const ISSUE_PATH = '/admin/site-issues';
export const COOKIE = '__Secure-nb-site-issues';
export const SESSION_SECONDS = 4 * 60 * 60;
const CONFIRM_SECONDS = 10 * 60;
const digest = value => createHash('sha256').update(value).digest('hex');
const match = (a, b) => typeof a === 'string' && typeof b === 'string'
  && Buffer.byteLength(a) === Buffer.byteLength(b)
  && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function allowedOrigin(url, env = process.env) {
  const { origin, hostname, protocol } = new URL(url);
  if (env.VERCEL_ENV && env.VERCEL_ENV !== 'production') return false;
  if (origin === 'https://nexbodyfit.com') return true;
  return !env.VERCEL && env.NODE_ENV !== 'production' && protocol === 'http:'
    && ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

export function issueAuth(env = process.env, now = Date.now()) {
  const keys = { dot: env.SITE_ISSUES_DOT_HASH, operator: env.SITE_ISSUES_OPERATOR_HASH };
  const secret = env.SITE_ISSUES_SESSION_SECRET;
  const validHash = hash => /^[a-f0-9]{64}$/.test(hash || '');
  // Missing, malformed or overlapping credentials must never elevate Dot.
  const ready = !!secret && secret.length >= 43 && keys.dot !== keys.operator;
  const sign = (role, purpose, value) => createHmac('sha256', secret)
    .update(JSON.stringify(['site-issues-v1', role, keys[role], purpose, value])).digest('base64url');
  const actor = (role, binding) => ({
    role, binding, canSend: role === 'operator' || env.SITE_ISSUES_DOT_SEND === 'enabled',
  });
  const validTime = (expires, ttl) => Number.isSafeInteger(expires) && expires > now && expires <= now + ttl * 1000;
  return {
    bearer(header) {
      if (!ready || !header) return null;
      const value = /^Bearer (nb_(?:notify|check)_[a-zA-Z0-9_-]{43})$/i.exec(header)?.[1];
      if (!value) return null;
      const role = value.startsWith('nb_notify_') ? 'operator' : 'dot';
      if (!validHash(keys[role]) || !match(digest(value), keys[role])) return null;
      return actor(role, 'bearer');
    },
    createSession(user) {
      const payload = [user.role, now + SESSION_SECONDS * 1000, randomBytes(18).toString('base64url')].join('.');
      return payload + '.' + sign(user.role, 'session', payload);
    },
    session(token) {
      if (!ready || typeof token !== 'string' || token.length > 160) return null;
      const fields = token.split('.');
      const [role, time, nonce, signature] = fields;
      if (fields.length !== 4 || !['dot', 'operator'].includes(role) || !validHash(keys[role])
        || !validTime(Number(time), SESSION_SECONDS) || !/^[a-zA-Z0-9_-]{24}$/.test(nonce)) return null;
      const payload = [role, time, nonce].join('.');
      return match(signature, sign(role, 'session', payload)) ? actor(role, nonce) : null;
    },
    confirmation(user, issue) {
      if (!user?.canSend) return undefined;
      const expires = now + CONFIRM_SECONDS * 1000;
      return expires + '.' + sign(user.role, 'send', [user.binding, expires, issue]);
    },
    confirmed(user, issue, token) {
      if (!user?.canSend || typeof token !== 'string' || token.length > 90) return false;
      const [time, signature, ...extra] = token.split('.');
      const expires = Number(time);
      return !extra.length && validTime(expires, CONFIRM_SECONDS)
        && match(signature, sign(user.role, 'send', [user.binding, expires, issue]));
    },
  };
}
