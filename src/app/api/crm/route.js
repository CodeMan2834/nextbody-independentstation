import { after, NextResponse } from 'next/server';
import { adminSettings } from '@/lib/admin-auth';
import { productionWorkspace } from '@/lib/crm/reminders.mjs';
import { database } from '@/lib/outreach/store.mjs';
import { identify, signOut, validToken } from '@/lib/crm/access.mjs';
import { syncInbox } from '@/lib/outreach/mail.mjs';
import { workspace, reconcile } from '@/lib/crm/service.mjs';
import { timingSafeEqual } from 'node:crypto';

export const runtime = 'nodejs';
export const maxDuration = 60;
const reply = (body, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
function daily(req) {
  const secret = process.env.CRON_SECRET;
  const header = Buffer.from(req.headers.get('authorization') || '');
  const expected = Buffer.from('Bearer ' + secret);
  return secret?.length >= 32 && header.length === expected.length && timingSafeEqual(header, expected);
}
async function run(req) {
  const post = req.method === 'POST';
  const origin = req.headers.get('origin');
  const productionOrigin = origin && origin === adminSettings().origin && req.nextUrl.origin === origin;
  if (post && (req.headers.get('content-type')?.split(';')[0] !== 'application/json' || !productionOrigin))
    return reply({ error: '请求来源无效，请从同一网站打开团队空间。' }, 403);
  const session = req.cookies.get('nexbody-crm')?.value;
  let db;
  try {
    if (post && req.nextUrl.searchParams.has('logout')) {
      if (productionWorkspace(process.env) && validToken(session)) {
        db = database();
        await signOut(db, session);
      }
      const out = reply({ ok: true });
      out.cookies.set('nexbody-crm', '', {
        maxAge: 0,
        path: '/api/crm',
        secure: true,
        httpOnly: true,
        sameSite: 'lax',
      });
      return out;
    }
    if (!post && daily(req)) return reply(await reconcile(true));
    if (process.env.CRM_TEAM_ENABLED !== 'true' || !productionWorkspace(process.env))
      return reply({ error: '团队空间尚未启用，请联系管理员。' }, 503);
    if (!validToken(session)) return reply({ error: '请使用已登记的企业邮箱登录。' }, 401);
    db = database();
    const actor = await identify(db, session);
    if (!actor) return reply({ error: '登录已失效，请重新登录。' }, 401);
    const user = actor.login;
    if (post && req.nextUrl.searchParams.has('sync')) {
      if (actor.role !== 'admin') return reply({ error: '仅主管可手动同步邮箱。' }, 403);
      if (!process.env.OUTREACH_MAIL_PASSWORD) return reply({ error: '邮箱未配置。' }, 503);
      const lock = await db.execute({
        sql: "INSERT INTO outreach_sync VALUES('crm-sync-after',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(value AS INTEGER)<?",
        args: [String(Date.now() + 120000), Date.now()],
      });
      if (!lock.rowsAffected) return reply({ error: '两分钟内已请求同步，请稍后刷新。' }, 429);
      // Fetch the inbox and Sent folder only. Never run the outreach dispatch job here.
      try {
        const result = await syncInbox(db);
        return reply({
          ok: true,
          busy: !!result.busy,
          partial: !!result.partial,
        });
      } catch {
        return reply({ error: 'Ling 邮箱同步未完成，请检查邮箱服务或稍后重试。' }, 503);
      }
    }
    let body;
    if (post) {
      const raw = await req.text();
      if (Buffer.byteLength(raw) > 2000000) return reply({ error: '提交内容过多，请分批操作。' }, 413);
      body = JSON.parse(raw);
    }
    const result = await workspace(user, body, session);
    if (post)
      after(async () => {
        try {
          await reconcile();
        } catch {
          console.warn('CRM reminder synchronization pending');
        }
      });
    return reply(result);
  } catch (e) {
    if (e.publicMessage) return reply({ error: e.publicMessage, confirmations: e.confirmations }, e.status);
    if (e.name === 'ZodError' || e instanceof SyntaxError)
      return reply(
        {
          error: '请检查字段格式和长度。' + (e.issues?.[0]?.path?.join('.') || ''),
        },
        400,
      );
    return reply({ error: '团队数据暂时不可用，请刷新或核对拓客库配置。' }, 503);
  } finally {
    db?.close();
  }
}
export const GET = run;
export const POST = run;
