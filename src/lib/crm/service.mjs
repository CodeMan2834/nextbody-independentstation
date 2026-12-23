import { database } from '../outreach/store.mjs';
import { identify } from './access.mjs';
import { snapshot as rawSnapshot } from '../../crm/source';
import { formalSource } from './admission.mjs';
import { reviews } from './review.mjs';
import { initialize, load, scope, save, recycle } from './workspace.mjs';
import { notificationMode, productionWorkspace, reminderSettings, syncReminders } from './reminders.mjs';

const snapshot = formalSource(rawSnapshot);
export { snapshot as teamSnapshot };

export function bootstrap() {
  return {
    name: process.env.CRM_ADMIN_NAME || 'CRM 管理员',
    login: process.env.CRM_ADMIN_MEMBER_ID,
    email: process.env.CRM_ADMIN_EMAIL,
    role: 'admin',
    notify: process.env.CRM_ADMIN_MEETING_NOTIFY === 'true' && notificationMode(process.env) === 'meetings',
    active: true,
  };
}
export async function reconcile(digest = false) {
  // Before opening a database, fail closed for previews, local tests and file copies.
  if (process.env.CRM_TEAM_ENABLED !== 'true' || !productionWorkspace(process.env)) return { enabled: false };
  const db = database();
  try {
    await initialize(db, bootstrap(), snapshot);
    // Scheduled mailbox refreshes do not imply permission to release customers.
    const recycled =
      digest && process.env.CRM_AUTO_RECYCLE_ENABLED === 'true' ? await recycle(db, snapshot) : 0;
    return {
      ...(await syncReminders(db, async () => (await load(db, snapshot)).data, {
        digest,
      })),
      recycled,
    };
  } finally {
    db.close();
  }
}
export async function workspace(login, body, session) {
  const local = !process.env.VERCEL && process.env.OUTREACH_DATABASE_URL?.startsWith('file:');
  if (process.env.CRM_TEAM_ENABLED !== 'true' || (!local && !productionWorkspace(process.env))) {
    throw Object.assign(Error('Inactive CRM environment'), {
      publicMessage: '此环境未启用团队空间。',
      status: 503,
    });
  }
  const db = database();
  try {
    await initialize(db, bootstrap(), snapshot);
    const check = async (tx) => {
      if (session && (await identify(tx, session))?.login !== login)
        throw Object.assign(Error('Session invalid'), {
          publicMessage: '登录已失效，请重新登录。',
          status: 401,
        });
    };
    if (body !== undefined) await save(db, login, body, snapshot, check);
    const state = await load(db, snapshot);
    const current = scope(state, login);
    if (current.data.canManage)
      current.pendingLeads = (await reviews(db, state)).items.filter((r) => !r.dismissed).length;
    await check(db);
    if (!current.data.operationsOnly) current.data.emailEnabled = reminderSettings(process.env).enabled;
    if (
      current.data.canManage &&
      (await db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='crm_reminder_outbox'")).rows
        .length
    ) {
      current.outbox = (
        await db.execute(
          "SELECT ref,kind,state,recipient,updated_ms,due_ms FROM crm_reminder_outbox WHERE state NOT IN ('retired','cancelled','elapsed') ORDER BY state IN ('attention','retry','cancel_retry','unknown') DESC,updated_ms DESC LIMIT 80",
        )
      ).rows;
    }
    return current;
  } finally {
    db.close();
  }
}
