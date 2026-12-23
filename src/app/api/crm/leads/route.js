import { NextResponse } from 'next/server';
import { adminSettings } from '@/lib/admin-auth';
import { productionWorkspace } from '@/lib/crm/reminders.mjs';
import { database } from '@/lib/outreach/store.mjs';
import { identify, validToken } from '@/lib/crm/access.mjs';
import { initialize } from '@/lib/crm/workspace.mjs';
import { bootstrap, teamSnapshot as snapshot } from '@/lib/crm/service.mjs';
import { review } from '@/lib/crm/review.mjs';
import { refusal } from '@/lib/crm/admission.mjs';

export const runtime = 'nodejs';
const reply = (value, status = 200) =>
  NextResponse.json(value, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
async function handle(req) {
  const post = req.method === 'POST';
  const origin = req.headers.get('origin');
  if (
    post &&
    (!origin ||
      origin !== req.nextUrl.origin ||
      origin !== adminSettings().origin ||
      req.headers.get('content-type')?.split(';')[0] !== 'application/json')
  )
    return reply({ error: '请从正式 CRM 打开。' }, 403);
  if (process.env.CRM_TEAM_ENABLED !== 'true' || !productionWorkspace(process.env))
    return reply({ error: '团队空间尚未启用。' }, 503);
  const session = req.cookies.get('nexbody-crm')?.value;
  if (!validToken(session)) return reply({ error: '请登录正式 CRM。' }, 401);
  let db;
  try {
    db = database();
    const actor = await identify(db, session);
    if (!actor) return reply({ error: '登录已失效。' }, 401);
    if (actor.role !== 'admin') return reply({ error: '仅主管可复核拓客线索。' }, 403);
    let body;
    if (post) {
      const raw = await req.text();
      if (Buffer.byteLength(raw) > 4096) return reply({ error: '请求过大。' }, 413);
      body = JSON.parse(raw);
    }
    await initialize(db, bootstrap(), snapshot);
    return reply(
      await review(db, actor.login, snapshot, body, async (conn) => {
        const current = await identify(conn, session);
        if (current?.role !== 'admin' || current.login !== actor.login) refusal('请重新登录。', 401);
      }),
    );
  } catch (e) {
    if (e.publicMessage) return reply({ error: e.publicMessage }, e.status);
    if (e.name === 'ZodError' || e instanceof SyntaxError)
      return reply({ error: '请核对线索与负责人信息。' }, 400);
    return reply({ error: '线索暂不可用，请稍后重试。' }, 503);
  } finally {
    db?.close();
  }
}
export const GET = handle;
export const POST = handle;
