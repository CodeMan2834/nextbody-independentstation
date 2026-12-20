import { after, NextResponse } from 'next/server';
import { Resend } from 'resend';
import { adminSettings } from '@/lib/admin-auth';
import { database } from '@/lib/outreach/store.mjs';
import { initialize } from '@/lib/crm/workspace.mjs';
import { bootstrap } from '@/lib/crm/service.mjs';
import { productionWorkspace } from '@/lib/crm/reminders.mjs';
import {
  dispatchCode,
  emailAddress,
  otpSeconds,
  prepareCode,
  validToken,
  sessionSeconds,
  verifyCode,
} from '@/lib/crm/access.mjs';

export const runtime = 'nodejs';
export const maxDuration = 60;
const respond = (status, error) =>
  NextResponse.json(error ? { error } : { ok: true }, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
  });
const options = { httpOnly: true, secure: true, sameSite: 'strict', path: '/api/crm' };
export async function POST(req) {
  const env = process.env;
  const origin = adminSettings().origin;
  if (
    !origin ||
    req.nextUrl.origin !== origin ||
    req.headers.get('origin') !== origin ||
    req.headers.get('content-type')?.split(';')[0] !== 'application/json'
  )
    return respond(403, '请从正式 CRM 登录。');
  if (
    env.CRM_TEAM_ENABLED !== 'true' ||
    !productionWorkspace(env) ||
    !env.RESEND_API_KEY ||
    !emailAddress(env.CRM_REMINDER_FROM) ||
    !(env.ADMIN_SESSION_SECRET?.length >= 32)
  )
    return respond(503, '正式登录尚未启用。');
  let db;
  try {
    const raw = await req.text();
    if (raw.length > 1024) return respond(400, '请检查输入。');
    const body = JSON.parse(raw);
    const email = emailAddress(body?.email);
    if (!email || !['request', 'verify'].includes(body?.action))
      return respond(400, '请使用已登记的公司邮箱。');
    db = database();
    const out = respond(200);
    if (body.action === 'request') {
      await initialize(db, bootstrap());
      const request = await prepareCode(db, email, env.ADMIN_SESSION_SECRET);
      const existing = req.cookies.get('crm-challenge')?.value;
      // A double click or refresh during the cooldown must not invalidate the code already in flight.
      out.cookies.set(
        'crm-challenge',
        !request.delivery && validToken(existing) ? existing : request.challenge,
        { ...options, maxAge: otpSeconds },
      );
      // The public response is the same for active, unknown, disabled and throttled addresses.
      if (request.delivery)
        after(async () => {
          let client;
          try {
            client = database();
            await dispatchCode(client, request, env.CRM_REMINDER_FROM, new Resend(env.RESEND_API_KEY).emails);
          } catch {
            console.warn('CRM login delivery failed');
          } finally {
            client?.close();
          }
        });
    } else {
      const session = await verifyCode(
        db,
        req.cookies.get('crm-challenge')?.value,
        email,
        body.code,
        env.ADMIN_SESSION_SECRET,
      );
      if (!session) return respond(401, '验证码有误或已失效，请在申请验证码的浏览器中重试。');
      out.cookies.set('crm-challenge', '', { ...options, maxAge: 0 });
      out.cookies.set('nexbody-crm', session, { ...options, maxAge: sessionSeconds });
    }
    return out;
  } catch (e) {
    if (e instanceof SyntaxError) return respond(400, '请检查输入。');
    return respond(503, '暂时无法登录，请稍后重试。');
  } finally {
    db?.close();
  }
}
