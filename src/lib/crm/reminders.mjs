import { createHash, randomUUID } from 'node:crypto';
import { Resend } from 'resend';

const minute = 60_000;
const day = 1440 * minute;
const crm = 'https://nexbodyfit.com/admin/crm.html?space=team';
const sql = (sql, ...args) => ({ sql, args });
const hash = (...fields) => createHash('sha256').update(JSON.stringify(fields)).digest('hex');
const compact = (s) =>
  String(s || '')
    .replace(/\s+/g, ' ')
    .trim();
const internal = (email) =>
  typeof email === 'string' &&
  /^[a-z0-9][a-z0-9._+-]{0,63}@nexbodyfit\.com$/i.test(email) &&
  !/[\r\n]|\.\.|\.@/.test(email);

// Only an explicit full-mode setting may activate inbox, handover and digest mail.
export function notificationMode(env) {
  const mode = env.CRM_NOTIFICATION_MODE ?? 'meetings';
  return ['meetings', 'all'].includes(mode) ? mode : null;
}
export const productionWorkspace = (env) =>
  env.VERCEL_ENV === 'production' && !!env.OUTREACH_DATABASE_URL?.startsWith('libsql://');

export function reminderSettings(env, provider) {
  const from = env.CRM_REMINDER_FROM?.trim();
  const mode = notificationMode(env);
  const onlyTo = env.CRM_REMINDER_ONLY_TO?.trim().toLowerCase();
  const validTarget = env.CRM_REMINDER_ONLY_TO === undefined || internal(onlyTo);
  const allowed = productionWorkspace(env) && !!(provider || env.RESEND_API_KEY);
  const enabled = !!(allowed && mode && validTarget && env.CRM_EMAIL_ENABLED === 'true' && internal(from));
  return { enabled, allowed, from, onlyTo, mode };
}

function directory(members, onlyTo) {
  // No guessing from contacts, display names, or an external invitee's email.
  const recipients = new Map();
  const names = new Set();
  for (const m of members) {
    if (names.has(m.name)) recipients.delete(m.name);
    else if (
      m.name &&
      m.active === true &&
      m.role !== 'operations' &&
      m.notify === true &&
      internal(m.email) &&
      (!onlyTo || m.email.toLowerCase() === onlyTo)
    ) {
      recipients.set(m.name, m.email.toLowerCase());
    }
    names.add(m.name);
  }
  return recipients;
}

function localTime(at, timeZone) {
  try {
    return (
      new Date(at).toLocaleString('sv-SE', {
        timeZone,
        dateStyle: 'short',
        timeStyle: 'short',
      }) +
      ' (' +
      timeZone +
      ')'
    );
  } catch {
    return '';
  }
}

function meetingText(c, m) {
  return [
    '会议　' + compact(m.title),
    '客户　' + compact(c.name),
    '北京　' + localTime(m.start, 'Asia/Shanghai'),
    c.zone &&
      c.zone !== 'Asia/Shanghai' &&
      localTime(m.start, c.zone) &&
      '当地　' + localTime(m.start, c.zone),
    m.minutes && '时长　' + m.minutes + ' 分钟',
    m.mode && '方式　' + compact(m.mode),
    m.place && m.status !== '已取消' && '地点或链接　' + compact(m.place),
    '查看客户　' + crm + '&customer=' + encodeURIComponent(c.id),
  ]
    .filter(Boolean)
    .join('\n');
}

function digestText(data, owner, today, now) {
  const todo = [];
  const overdue = (due) => due && due <= today;
  const clients = new Map(data.customers.map((c) => [c.id, c]));
  for (const c of data.customers) {
    if (c.owner !== owner || c.status === '已停联') continue;
    if (c.status === '待我方回复') todo.push('待回复　' + compact(c.name));
    if (overdue(c.due) && c.next) todo.push(c.due + '　' + compact(c.name) + ' · ' + compact(c.next));
  }
  for (const t of data.tasks || []) {
    const c = clients.get(t.customerId);
    if (!c || c.status === '已停联' || t.done || t.owner !== owner || !overdue(t.due)) continue;
    todo.push(t.due + '　' + compact(c.name) + ' · ' + compact(t.title));
  }
  for (const m of data.meetings) {
    const c = clients.get(m.customerId);
    if (
      c &&
      c.status !== '已停联' &&
      (m.owner || c.owner) === owner &&
      m.status === '已确认' &&
      Date.parse(m.start) + (m.minutes || 0) * minute < now
    ) {
      todo.push('待更新会议结果　' + compact(c.name) + ' · ' + compact(m.title));
    }
  }
  return (
    todo.length &&
    ['今日待处理 ' + todo.length + ' 项', ...todo.slice(0, 20), '查看工作台　' + crm].join('\n')
  );
}

// A full snapshot can be re-read many times, including after prolonged mailbox
// downtime. Save a baseline before dispatch so the first run only observes
// assignments and replies. No excerpts, mail subjects or contact data are kept.
async function accountEvents(db, data, { now, token, revision }, members) {
  const cursor = (await db.execute('SELECT * FROM crm_reminder_cursor WHERE id=1')).rows[0];
  const since = cursor?.started_ms ?? now;
  const previous = new Map(JSON.parse(cursor?.positions || '[]'));
  const next = [];
  const notices = [];
  const enabledDay = new Date(since + 480 * minute).toISOString().slice(0, 10);
  for (const c of data.customers) {
    const old = previous.get(c.id);
    const to = c.status !== '已停联' && members.get(c.owner);
    const subscriber = to ? hash(to) : '';
    const same = old && old.owner === c.owner && old.subscriber === subscriber;
    let last = old?.last ?? since;
    for (const entry of c.history || []) {
      if (entry.kind !== '收到回信') continue;
      const at = Date.parse(entry.at);
      if (at > last && at <= now) last = at;
    }
    const item = { owner: c.owner || '', subscriber, last };
    if (cursor && to) {
      const reassigned = old ? old.owner !== c.owner : c.created >= enabledDay;
      if (reassigned) item.assignment = randomUUID();
      else if (same && old.assignment) item.assignment = old.assignment;
      if (c.status === '待我方回复') {
        if (last > (old?.last ?? since)) item.reply = last;
        else if (same && old.reply) item.reply = old.reply;
      }
      const text =
        '客户　' + compact(c.name) + '\n查看客户　' + crm + '&customer=' + encodeURIComponent(c.id);
      if (item.assignment)
        notices.push([c.id, 'assignment', to, '您有新分配的客户', text, 0, item.assignment]);
      if (item.reply)
        notices.push([
          c.id,
          'reply',
          to,
          '客户有新回复，待跟进',
          text + '\n收到时间　' + localTime(item.reply, 'Asia/Shanghai'),
          0,
          item.reply,
        ]);
    }
    next.push([c.id, item]);
  }
  const positions = JSON.stringify(next);
  if (positions !== cursor?.positions)
    await db.execute(
      sql(
        'INSERT OR REPLACE INTO crm_reminder_cursor SELECT 1,?,? WHERE EXISTS ' +
          '(SELECT 1 FROM crm_reminder_lock WHERE token=? AND revision=?)',
        since,
        positions,
        token,
        revision,
      ),
    );
  return notices;
}

async function plan(db, data, rows, options, stats) {
  const { from, now, digest } = options;
  const jobs = new Map();
  const clients = new Map(data.customers.map((c) => [c.id, c]));
  const members = directory(data.members, options.onlyTo);
  const confirmed = new Set(
    rows
      .filter((r) => (r.kind === 'confirm' && r.state === 'accepted') || r.kind === 'cancel')
      .map((r) => hash(r.ref, r.recipient)),
  );
  function add(ref, kind, to, subject, text, due = 0, event) {
    const mail = { from, to, subject: 'NEXBODY CRM · ' + subject, text };
    if (due) mail.scheduledAt = new Date(due).toISOString();
    const slot = event ? hash(ref, kind, to, event) : hash(ref, kind, to);
    jobs.set(slot, { ref, slot, kind, mail, due, fingerprint: hash(mail) });
  }
  for (const m of data.meetings) {
    const c = clients.get(m.customerId);
    const start = Date.parse(m.start);
    if (
      !c ||
      c.status === '已停联' ||
      c.pool?.state === 'public' ||
      !['已确认', '已取消'].includes(m.status) ||
      !(start > now)
    )
      continue;
    // A migrated record without an explicit reminder choice is not an opt-in.
    if (options.mode === 'meetings' && !Array.isArray(m.reminders)) continue;
    const offsets = [...new Set(m.reminders ?? [1440, 30])].filter(
      (n) => Number.isInteger(n) && n > 0 && n <= 7 * 1440,
    );
    if (!offsets.length) continue;
    const names = new Set([m.owner || c.owner, ...(m.attendees || [])]);
    const body = meetingText(c, m);
    const label = ' · ' + compact(m.title).slice(0, 100);
    for (const name of names) {
      const to = members.get(name);
      if (!to) {
        stats.skipped++;
        continue;
      }
      if (m.status === '已取消') {
        // Only notify current members who actually got a confirmation from us.
        if (confirmed.has(hash(m.id, to))) add(m.id, 'cancel', to, '会议取消' + label, body);
        continue;
      }
      add(m.id, 'confirm', to, '会议确认' + label, body);
      for (const n of offsets) {
        const due = start - n * minute;
        if (due <= now || due > now + 30 * day) continue;
        const lead = n % 60 ? n + ' 分钟' : n / 60 + ' 小时';
        add(m.id, 'before-' + n, to, '会议将在 ' + lead + '后开始' + label, body, due);
      }
    }
  }
  if (options.mode !== 'all') return jobs;
  for (const event of await accountEvents(db, data, options, members)) add(...event);
  const beijing = new Date(now + 8 * 60 * minute);
  if (digest && beijing.getUTCHours() >= 8) {
    const today = beijing.toISOString().slice(0, 10);
    for (const [owner, to] of members) {
      const text = digestText(data, owner, today, now);
      if (text) add(today, 'digest', to, '每日工作摘要 · ' + today, text);
    }
  }
  return jobs;
}

const schema = [
  'CREATE TABLE IF NOT EXISTS crm_reminder_lock (id INTEGER PRIMARY KEY, token TEXT, until_ms INTEGER, revision INTEGER)',
  'CREATE TABLE IF NOT EXISTS crm_reminder_cursor (id INTEGER PRIMARY KEY, started_ms INTEGER, positions TEXT)',
  // Keep audit metadata, not the email text, notes, location, or meeting link.
  'CREATE TABLE IF NOT EXISTS crm_reminder_outbox (' +
    'id TEXT PRIMARY KEY, ref TEXT, slot TEXT, kind TEXT, fingerprint TEXT, recipient TEXT, due_ms INTEGER,' +
    'state TEXT, provider_id TEXT, created_ms INTEGER, updated_ms INTEGER, attempts INTEGER, retry_ms INTEGER)',
  'CREATE INDEX IF NOT EXISTS crm_reminder_active ON crm_reminder_outbox(state,due_ms)',
];

async function reconcile(db, data, options, stats) {
  const { emails, now, token, revision } = options;
  // Do not process unrelated historical outbox entries during a meeting-only rollout.
  const subset = options.mode === 'all' ? '' : " AND (kind IN ('confirm','cancel') OR kind LIKE 'before-%')";
  const [, { rows }] = await db.batch(
    [
      sql(
        "UPDATE crm_reminder_outbox SET state='elapsed',updated_ms=? WHERE state IN ('scheduled','cancel_retry') AND due_ms<=?" +
          subset,
        now,
        now,
      ),
      "SELECT * FROM crm_reminder_outbox WHERE state NOT IN ('retired','cancelled','elapsed')" + subset,
    ],
    'write',
  );
  // A later full-mode opt-in must establish a fresh baseline, not replay activity
  // that took place while the organization only requested meeting reminders.
  if (!stats.enabled || options.mode !== 'all') await db.execute('DELETE FROM crm_reminder_cursor');
  const desired = stats.enabled ? await plan(db, data, rows, options, stats) : new Map();
  const blocked = new Set();
  const mark = (id, state, providerId = null, retry = 0) =>
    db.execute(
      sql(
        'UPDATE crm_reminder_outbox SET state=?,updated_ms=?,provider_id=COALESCE(?,provider_id),retry_ms=? WHERE id=?',
        state,
        now,
        providerId,
        retry,
        id,
      ),
    );

  // Withdraw obsolete scheduled mail first. Do not replace a job while its prior
  // cancellation is unresolved, even after a handover to a different address.
  const retries = new Map();
  for (const r of rows) {
    const job = desired.get(r.slot);
    if (job && (r.kind === 'reply' || r.kind === 'assignment') && r.state === 'accepted') {
      desired.delete(r.slot);
      continue;
    }
    if (r.kind === 'digest' && r.ref === new Date(now + 8 * 60 * minute).toISOString().slice(0, 10)) {
      if (!job) continue;
      if (r.state === 'accepted' || (r.fingerprint !== job.fingerprint && r.state !== 'retry')) {
        desired.delete(r.slot);
        continue;
      }
    }
    if (job?.fingerprint === r.fingerprint && r.state !== 'cancel_retry') {
      if (r.state === 'scheduled' || r.state === 'accepted') desired.delete(r.slot);
      else retries.set(r.slot, r);
      continue;
    }
    if (r.state === 'scheduled' || r.state === 'cancel_retry') {
      let cancelled = false;
      try {
        const result = await emails.cancel(r.provider_id);
        cancelled = !result.error && result.data?.id === r.provider_id;
        if (!cancelled && emails.get) {
          const lookup = await emails.get(r.provider_id);
          cancelled = lookup.data?.last_event === 'canceled';
        }
      } catch {
        /* Retry on next reconciliation. */
      }
      await mark(r.id, cancelled ? 'cancelled' : 'cancel_retry');
      if (cancelled) stats.cancelled++;
      else {
        stats.failed++;
        blocked.add(r.ref);
      }
    } else if (r.due_ms > now && ['dispatch', 'unknown', 'attention'].includes(r.state)) {
      // Ambiguous provider response and our copy is now stale. Never replay a
      // superseded payload to discover its id. Surface for manual verification.
      await mark(r.id, 'attention');
      blocked.add(r.ref);
      stats.failed++;
    } else if (
      r.kind === 'confirm' &&
      r.state === 'accepted' &&
      desired.has(hash(r.ref, 'cancel', r.recipient))
    ) {
      // Keep evidence of the original confirmation until a cancellation is
      // actionable, including a later run after a failed provider withdrawal.
      continue;
    } else {
      await mark(r.id, 'retired');
    }
  }

  for (const j of desired.values()) {
    if (blocked.has(j.ref)) continue;
    const old = retries.get(j.slot);
    // Resend's idempotency window is 24 h. Do not blindly repeat a request
    // after a timeout if the provider can no longer recognize its key.
    if (
      old &&
      (old.state === 'attention' ||
        old.attempts >= 6 ||
        (old.state !== 'retry' && now - old.created_ms >= day - minute))
    ) {
      if (old.state !== 'attention') await mark(old.id, 'attention');
      stats.failed++;
      continue;
    }
    if (old?.retry_ms > now) continue;
    const id = old?.id || randomUUID();
    // Do not dispatch from a stale snapshot if someone just edited a meeting.
    const guard = ' EXISTS(SELECT 1 FROM crm_reminder_lock WHERE token=? AND revision=?)';
    const claim = old
      ? sql(
          "UPDATE crm_reminder_outbox SET state='dispatch',attempts=attempts+1,updated_ms=? WHERE id=? AND" +
            guard,
          now,
          id,
          token,
          revision,
        )
      : sql(
          'INSERT INTO crm_reminder_outbox (id,ref,slot,kind,fingerprint,recipient,due_ms,state,created_ms,updated_ms,attempts,retry_ms) ' +
            "SELECT ?,?,?,?,?,?,?,'dispatch',?,?,1,0 WHERE" +
            guard,
          id,
          j.ref,
          j.slot,
          j.kind,
          j.fingerprint,
          j.mail.to,
          j.due,
          now,
          now,
          token,
          revision,
        );
    if (!(await db.execute(claim)).rowsAffected) return;
    let result;
    try {
      result = await emails.send(j.mail, { idempotencyKey: 'nexbody-crm/' + id });
    } catch {
      /* A timeout may occur after acceptance; reuse this exact key. */
    }
    if (result?.error || !result?.data?.id) {
      const rejected = result?.error?.statusCode >= 400 && result.error.statusCode < 500;
      await mark(id, rejected ? 'retry' : 'unknown', null, now + minute * 2 ** (old?.attempts || 0));
      stats.failed++;
      continue;
    }
    const state = j.due ? 'scheduled' : 'accepted';
    await mark(id, state, result.data.id);
    if (j.kind === 'cancel') {
      await db.execute(
        sql(
          "UPDATE crm_reminder_outbox SET state='retired',updated_ms=? WHERE slot=? AND state='accepted'",
          now,
          hash(j.ref, 'confirm', j.mail.to),
        ),
      );
    }
    stats[state]++;
  }
}

// Supply the complete server-side workspace, never a sales user's filtered
// response. A loader lets a concurrent edit trigger a fresh pass before unlock.
export async function syncReminders(
  db,
  data,
  { now = Date.now(), env = process.env, digest = false, emails } = {},
) {
  now = Number(now);
  const { enabled, allowed, from, onlyTo, mode } = reminderSettings(env, emails);
  const stats = { enabled, busy: false, scheduled: 0, accepted: 0, cancelled: 0, failed: 0, skipped: 0 };
  // Explicitly switching the feature off with credentials present should also
  // withdraw future deliveries previously queued with Resend.
  if (!enabled && (!allowed || env.CRM_EMAIL_ENABLED !== 'false')) return stats;
  const token = randomUUID();
  const lock = sql(
    'INSERT INTO crm_reminder_lock VALUES(1,?,?,1) ON CONFLICT(id) DO UPDATE SET ' +
      'token=CASE WHEN until_ms<=? THEN excluded.token ELSE token END,' +
      'until_ms=CASE WHEN until_ms<=? THEN excluded.until_ms ELSE until_ms END,' +
      'revision=revision+1 RETURNING token,revision',
    token,
    now + 3 * minute,
    now,
    now,
  );
  const current = (await db.batch([...schema, lock], 'write')).at(-1).rows[0];
  if (current.token !== token) return { ...stats, busy: true };
  try {
    const options = {
      from,
      onlyTo,
      mode,
      now,
      digest,
      token,
      emails: emails || new Resend(env.RESEND_API_KEY).emails,
    };
    let revision = current.revision;
    for (let pass = 0; pass < 3; pass++) {
      const full = typeof data === 'function' ? await data() : data;
      if (
        enabled &&
        (!Array.isArray(full?.members) || !Array.isArray(full.customers) || !Array.isArray(full.meetings))
      ) {
        throw Error('CRM 提醒需要完整的工作空间');
      }
      await reconcile(db, full, { ...options, revision }, stats);
      const released = await db.execute(
        sql('DELETE FROM crm_reminder_lock WHERE token=? AND revision=?', token, revision),
      );
      if (released.rowsAffected || typeof data !== 'function') break;
      revision = (await db.execute(sql('SELECT revision FROM crm_reminder_lock WHERE token=?', token)))
        .rows[0]?.revision;
      if (!revision) break;
    }
    return stats;
  } finally {
    await db.execute(sql('DELETE FROM crm_reminder_lock WHERE token=?', token));
  }
}
