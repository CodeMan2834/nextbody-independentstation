import { createClient } from '@libsql/client';
import { allowedOrigin, COOKIE, ISSUE_PATH, issueAuth, SESSION_SECONDS } from './auth.mjs';
import { checkDelivery, sendNotification } from './delivery.mjs';
import { parseIssue } from './issue.mjs';
import { renderIssuePage } from './view.mjs';

const headers = {
  // Keep the authenticated address preview readable without CDN-injected scripts.
  'Cache-Control': 'private, no-store, no-transform, max-age=0',
  'Vary': 'Cookie, Authorization',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
};
const json = (body, status = 200) => Response.json(body, { status, headers });
const error = (message, status) => json({ ok: false, message }, status);
const invalidLogin = () => error('专用密钥无效或会话已过期，请重新连接。', 401);
const maxBytes = 40 * 1024;

// Uses the existing operational Turso connection, with no CRM, queue or analytics handlers.
function openLedger(env) {
  const url = env.OUTREACH_DATABASE_URL;
  const authToken = env.OUTREACH_DATABASE_TOKEN;
  if (!url || url === env.TURSO_DATABASE_URL || /nexbody-analytics/i.test(url)) return null;
  if (!env.VERCEL && env.NODE_ENV !== 'production' && url.startsWith('file:')) return createClient({ url });
  if (!authToken || !/^libsql:\/\/[a-z0-9.-]+\.turso\.io\/?$/i.test(url)) return null;
  return createClient({
    url, authToken,
    fetch: (input, init) => fetch(input, { ...init, cache: 'no-store', signal: AbortSignal.timeout(6000) }),
  });
}

async function parseBody(request) {
  if (!request.body || Number(request.headers.get('content-length') || 0) > maxBytes) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch { return null; }
}

function loginResponse(token) {
  const response = json({ ok: true });
  const attrs = ['Path=' + ISSUE_PATH, 'HttpOnly', 'Secure', 'SameSite=Strict', 'Max-Age=' + (token ? SESSION_SECONDS : 0)];
  response.headers.set('Set-Cookie', [COOKIE + '=' + token, ...attrs].join('; '));
  return response;
}

export function createIssueHandler({ env = process.env, open = openLedger, check = checkDelivery, send = sendNotification } = {}) {
  return async function handle(request) {
    const url = new URL(request.url);
    if (!allowedOrigin(url, env) || url.search) return error('请使用官网专用入口，网址中不能带参数。', 403);
    const auth = issueAuth(env);
    const header = request.headers.get('authorization');
    const user = header === null ? auth.session(request.cookies?.get(COOKIE)?.value) : auth.bearer(header);
    if (request.method === 'GET') {
      if (header !== null && !user) return invalidLogin();
      return new Response(renderIssuePage(user), {
        headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
      });
    }
    if (request.method !== 'POST') return error('请求方式不支持。', 405);
    const origin = request.headers.get('origin');
    // Server clients may omit Origin only when authenticating with a dedicated bearer key.
    if ((origin !== null || header === null) && origin !== url.origin) return error('不接受跨站请求。', 403);
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) return error('请使用 JSON。', 415);
    if (!user) return invalidLogin();
    const body = await parseBody(request);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return error('请求内容无效或过长。', 400);
    if (body.action === 'login' || body.action === 'logout') {
      if (Object.keys(body).length !== 1 || origin !== url.origin) return error('登录请求无效。', 400);
      if (body.action === 'logout') return loginResponse('');
      if (header === null) return invalidLogin();
      return loginResponse(auth.createSession(user));
    }
    if (body.action === 'send' && !user.canSend) return error('当前密钥只允许检查，未开启自动通知。', 403);
    const parsed = parseIssue(body);
    if (parsed.error) return error(parsed.error, 400);
    const { action, issue, confirmation } = parsed;
    if (action === 'send' && !auth.confirmed(user, issue, confirmation)) {
      return error('内容已变更或确认已过期，请重新执行「仅检查」。', 409);
    }
    let db;
    try {
      db = open(env);
      const result = action === 'check' ? await check(db, issue.issueId) : await send(db, issue);
      const canSend = action === 'check' && result.status === 'ready' && user.canSend;
      return json({
        ...result, ok: !['unconfigured', 'failed', 'uncertain'].includes(result.status),
        issueId: issue.issueId, canSend,
        ...(canSend ? { confirmation: auth.confirmation(user, issue) } : {}),
      });
    } catch {
      return error('通知服务暂时不可用，请先核对状态，勿重复发送。', 503);
    } finally {
      db?.close();
    }
  };
}
