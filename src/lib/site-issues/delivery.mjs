import { Resend } from 'resend';

const hour = 60 * 60 * 1000;
const limit = 10;
const schema = [
  `CREATE TABLE IF NOT EXISTS website_issue_notifications (
    attempt INTEGER PRIMARY KEY,
    issue_id TEXT NOT NULL,
    started_ms INTEGER NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('pending','accepted','uncertain','failed')),
    accepted_ms INTEGER
  )`,
  // A new attempt is only possible after a definite rejection. Timeouts, crashes
  // and missing acknowledgements must not reopen the issue, even days later.
  `CREATE UNIQUE INDEX IF NOT EXISTS website_issue_active
   ON website_issue_notifications(issue_id) WHERE state <> 'failed'`,
  'CREATE INDEX IF NOT EXISTS website_issue_history ON website_issue_notifications(issue_id, attempt DESC)',
  'CREATE INDEX IF NOT EXISTS website_issue_time ON website_issue_notifications(started_ms)',
];

const unavailable = () => ({
  status: 'unconfigured',
  message: '暂时无法核验发信配置或通知记录，已暂停发送。请联系管理员。',
});
const uncertain = () => ({
  status: 'uncertain',
  message: '发信结果待核实，已阻止重复发送。请按问题编号核对邮件服务记录。',
});

function lookup(issueId, now) {
  return {
    sql: `SELECT
      (SELECT count(*) FROM website_issue_notifications WHERE started_ms > ?) AS attempts,
      record.state, record.started_ms, record.accepted_ms
      FROM (SELECT 1) LEFT JOIN website_issue_notifications AS record
      ON record.issue_id = ? ORDER BY record.attempt DESC LIMIT 1`,
    args: [now - hour, issueId],
  };
}

function describe(row, now) {
  if (row.state === 'accepted') {
    return {
      status: 'duplicate',
      message: '邮件服务已受理此问题的通知，本次未重复发送。',
      notifiedAt: new Date(Number(row.accepted_ms)).toISOString(),
    };
  }
  if (row.state === 'pending' && now - row.started_ms < 5 * 60 * 1000) {
    return { status: 'pending', message: '此问题正在发送中，请稍后选择「仅检查」核对状态。' };
  }
  if (row.state && row.state !== 'failed') return uncertain();
  if (Number(row.attempts) >= limit) {
    return { status: 'limited', message: '过去一小时已尝试发送 10 次通知，请稍后再检查。' };
  }
  if (row.state === 'failed') {
    return { status: 'ready', message: '上次通知被邮件服务拒绝，可重新确认发送。本次检查未发信。' };
  }
  return { status: 'ready', message: '检查通过，此问题尚无已受理的通知。本次检查未发信。' };
}

function configured(db, issueId, options) {
  return db && /^[a-f0-9]{64}$/.test(issueId) &&
    (options.resend ? typeof options.resend.emails?.send === 'function' : process.env.RESEND_API_KEY?.trim());
}

export async function checkDelivery(db, issueId, options = {}) {
  if (!configured(db, issueId, options)) return unavailable();
  const now = options.now ?? Date.now();
  try {
    const table = await db.execute(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='website_issue_notifications'",
    );
    if (!table.rows.length) return describe({ attempts: 0 }, now);
    return describe((await db.execute(lookup(issueId, now))).rows[0], now);
  } catch {
    return unavailable();
  }
}

function email(issue) {
  return {
    from: 'info@nexbodyfit.com',
    to: 'lynn@nexbodyfit.com',
    subject: `NEXBODY 官网问题反馈 [${issue.issueId.slice(0, 12)}]`,
    text: [
      '问题描述', issue.description, '',
      '页面链接', issue.pageUrl, '',
      'GitHub 提交记录', issue.commits, '',
      '修复建议', issue.suggestion, '',
      '问题编号', issue.issueId,
    ].join('\n'),
  };
}

export async function sendNotification(db, issue, options = {}) {
  const { issueId } = issue;
  if (!configured(db, issueId, options)) return unavailable();
  const now = options.now ?? Date.now();
  let attempt;
  try {
    // Claim and check capacity in one write transaction, including failed attempts.
    // Never hold a database transaction open during the Resend network call.
    const results = await db.batch([
      ...schema,
      {
        sql: `INSERT INTO website_issue_notifications(issue_id,started_ms,state)
          SELECT ?,?,'pending' WHERE
          (SELECT count(*) FROM website_issue_notifications WHERE started_ms > ?) < ?
          ON CONFLICT DO NOTHING RETURNING attempt`,
        args: [issueId, now, now - hour, limit],
      },
      lookup(issueId, now),
    ], 'write');
    attempt = results.at(-2).rows[0]?.attempt;
    if (!attempt) return describe(results.at(-1).rows[0], now);
  } catch {
    return unavailable();
  }

  let state = 'uncertain';
  try {
    const resend = options.resend ?? new Resend(process.env.RESEND_API_KEY);
    const result = await resend.emails.send(email(issue), {
      idempotencyKey: `website-issue/${issueId}`,
      signal: AbortSignal.timeout(12000),
    });
    if (!result.error && typeof result.data?.id === 'string' && result.data.id.trim()) {
      state = 'accepted';
    } else if (!result.data && [400, 401, 403, 422, 429].includes(result.error?.statusCode)) {
      state = 'failed';
    }
  } catch {
    // A transport error does not establish whether the provider accepted the email.
  }
  const acceptedAt = state === 'accepted' ? options.now ?? Date.now() : null;
  try {
    const update = await db.execute({
      sql: `UPDATE website_issue_notifications SET state=?, accepted_ms=?
        WHERE attempt=? AND issue_id=? AND state='pending'`,
      args: [state, acceptedAt, attempt, issueId],
    });
    if (update.rowsAffected !== 1) return uncertain();
  } catch {
    return uncertain();
  }
  if (state === 'accepted') {
    return {
      status: 'accepted',
      notifiedAt: new Date(acceptedAt).toISOString(),
      message: '邮件服务已受理通知，实际送达请以收件箱为准。',
    };
  }
  if (state === 'failed') {
    return { status: 'failed', message: '邮件服务拒绝了此次通知。请排查后重新检查，再决定是否发送。' };
  }
  return uncertain();
}
