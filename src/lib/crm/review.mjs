import { z } from 'zod';
import { load, scope, save } from './workspace.mjs';
import { candidates, refusal } from './admission.mjs';
import { statement as sql, today } from '../outreach/store.mjs';

const action = z.strictObject({
  action: z.enum(['convert', 'dismiss', 'restore']),
  domain: z.string().min(1).max(253),
  owner: z.string().trim().max(100).optional(),
});
export async function reviews(db, state) {
  const { rows } = await db.execute('SELECT domain,dismissed_at FROM crm_lead_review');
  return candidates(state, new Map(rows.map((r) => [r.domain, r.dismissed_at])));
}
export async function review(db, login, adapt, body, check) {
  const op = body === undefined ? null : action.parse(body);
  const tx = op && op.action !== 'convert' ? await db.transaction('write') : null;
  const conn = tx || db;
  try {
    const state = await load(conn, adapt);
    const view = scope(state, login);
    if (!view.data.canManage) refusal('仅主管可复核拓客线索。', 403);
    const list = await reviews(conn, state);
    await check(conn);
    if (!op) return list;
    const row = list.items.find((r) => r.domain === op.domain);
    if (!row) refusal('线索已处理或不在待确认范围。');
    if (tx) {
      const at = new Date().toISOString();
      await tx.batch([
        op.action === 'dismiss'
          ? sql('INSERT OR REPLACE INTO crm_lead_review VALUES(?,?,?)', op.domain, at, login)
          : sql('DELETE FROM crm_lead_review WHERE domain=?', op.domain),
        sql(
          'INSERT INTO crm_audit(at,actor,operations) VALUES(?,?,?)',
          at,
          login,
          JSON.stringify([['lead', op.domain, op.action]]),
        ),
      ]);
      await tx.commit();
    } else {
      if (row.blocked || row.duplicate || row.dismissed) refusal('线索当前无法转入，请先核实状态。');
      if (!op.owner) refusal('请选择负责人。', 400);
      const source = state.mailbox.items.find((r) => r.domain === op.domain);
      const value = adapt.single(source);
      delete value.history;
      delete value.promotedProduct;
      value.created = today();
      value.owner = op.owner;
      value.source = '拓客转入';
      if (source.mail_state === 'queued') value.status = '待首次联系';
      await save(
        db,
        login,
        {
          version: view.version,
          ops: [
            {
              type: 'customers',
              id: op.domain,
              value,
              link: op.domain,
              fromReview: true,
            },
          ],
        },
        adapt,
        async (locked) => {
          await check(locked);
          const now = await locked.execute(
            sql('SELECT revision FROM outreach_companies WHERE domain=?', op.domain),
          );
          const hidden = await locked.execute(
            sql('SELECT dismissed_at FROM crm_lead_review WHERE domain=?', op.domain),
          );
          if (
            now.rows[0]?.revision !== source.version ||
            (hidden.rows.length &&
              (!row.lastReply || Date.parse(row.lastReply) <= Date.parse(hidden.rows[0].dismissed_at)))
          )
            refusal('该线索刚有变化，请刷新后确认。');
        },
      );
    }
    return { ok: true };
  } finally {
    tx?.close();
  }
}
