import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
const q = (sql, ...args) => ({ sql, args });
const digest = (token) => createHash('sha256').update(token).digest('hex');
const token = () => randomBytes(32).toString('hex');
export const validToken = (t) => typeof t === 'string' && /^[a-f0-9]{64}$/.test(t);
export const emailAddress = (x) =>
  typeof x === 'string' &&
  /^[a-z0-9][a-z0-9._+-]{0,63}@nexbodyfit\.com$/i.test(x.trim()) &&
  !/\.\.|\.@|[\r\n]/.test(x)
    ? x.trim().toLowerCase()
    : '';
export const sessionSeconds = 8 * 3600;
export const otpSeconds = 600;
const memberAddress = "lower(json_extract(m.payload,'$.email'))";
const active = "m.kind='members' AND json_extract(m.payload,'$.active')=1";
const mac = (secret, challenge, email, code) =>
  createHmac('sha256', secret)
    .update(['nexbody-crm-login-v1', challenge, email, code].join('\n'))
    .digest('hex');
export const accessSchema = [
  "CREATE TABLE IF NOT EXISTS crm_access (challenge TEXT PRIMARY KEY, login TEXT NOT NULL, proof TEXT, issued INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, session TEXT UNIQUE, expires INTEGER, delivery TEXT NOT NULL DEFAULT 'pending')",
  'CREATE INDEX IF NOT EXISTS crm_access_issued ON crm_access(issued)',
  // Invalidate both outstanding codes and sessions whenever an administrator replaces a member.
  "CREATE TRIGGER IF NOT EXISTS crm_access_replace AFTER INSERT ON crm_record WHEN NEW.kind='members' BEGIN DELETE FROM crm_access WHERE login=NEW.ident; END",
  "CREATE TRIGGER IF NOT EXISTS crm_access_revoke AFTER UPDATE ON crm_record WHEN NEW.kind='members' AND (json_extract(NEW.payload,'$.email') IS NOT json_extract(OLD.payload,'$.email') OR json_extract(NEW.payload,'$.active') IS NOT json_extract(OLD.payload,'$.active') OR json_extract(NEW.payload,'$.role') IS NOT json_extract(OLD.payload,'$.role')) BEGIN DELETE FROM crm_access WHERE login=NEW.ident; END",
];
export async function prepareCode(db, email, secret, now = Date.now()) {
  const challenge = token(),
    request = { challenge };
  if (!secret || secret.length < 32) throw Error('Login unavailable');
  email = emailAddress(email);
  if (!email) return request;
  const code = String(randomInt(100000000)).padStart(8, '0');
  const hour = 3600000;
  // Send only to a current pre-registered address. Serialize limits with the reservation.
  const [, reservation] = await db.batch(
    [
      q('DELETE FROM crm_access WHERE issued<?', now - 24 * hour),
      q(
        'INSERT INTO crm_access(challenge,login,proof,issued) SELECT ?,m.ident,?,? FROM crm_record m WHERE ' +
          active +
          ' AND ' +
          memberAddress +
          '=? ' +
          'AND NOT EXISTS(SELECT 1 FROM crm_access WHERE login=m.ident AND issued>?) ' +
          'AND (SELECT count(*) FROM crm_access WHERE login=m.ident AND issued>?)<6 ' +
          'AND (SELECT count(*) FROM crm_access WHERE issued>?)<24 AND (SELECT count(*) FROM crm_access)<60 LIMIT 1',
        digest(challenge),
        mac(secret, challenge, email, code),
        now,
        email,
        now - 60000,
        now - hour,
        now - hour,
      ),
    ],
    'write',
  );
  if (reservation.rowsAffected === 1) request.delivery = { email, code };
  return request;
}

export async function dispatchCode(db, request, from, emails) {
  if (!request.delivery) return;
  const { email, code } = request.delivery;
  let accepted = false;
  try {
    if (!emailAddress(from)) throw Error('Sender unavailable');
    const result = await emails.send(
      {
        from: 'NEXBODY CRM <' + from + '>',
        to: email,
        subject: 'NEXBODY CRM · 登录验证码',
        text:
          '你的登录验证码为 ' +
          code +
          '，10 分钟内有效。请在发起登录的浏览器中输入。请勿转发或向任何人透露。若非本人操作，请忽略。',
      },
      { idempotencyKey: 'crm-login-' + digest(request.challenge) },
    );
    accepted = !!result?.data?.id && !result?.error;
  } finally {
    await db.execute(
      q(
        'UPDATE crm_access SET delivery=?,proof=CASE WHEN ? THEN proof ELSE NULL END WHERE challenge=?',
        accepted ? 'accepted' : 'failed',
        Number(accepted),
        digest(request.challenge),
      ),
    );
  }
  if (!accepted) throw Error('Delivery unavailable');
}
export async function verifyCode(db, challenge, email, code, secret, now = Date.now()) {
  email = emailAddress(email);
  if (
    !email ||
    !validToken(challenge) ||
    typeof code !== 'string' ||
    !/^\d{8}$/.test(code) ||
    !secret ||
    secret.length < 32
  )
    return null;
  const session = token(),
    key = digest(challenge);
  const proof = mac(secret, challenge, email, code);
  const grant = await db.execute(
    q(
      'UPDATE crm_access SET tries=tries+1, session=CASE WHEN proof=? THEN ? END, expires=CASE WHEN proof=? THEN ? END, proof=CASE WHEN proof=? OR tries>=4 THEN NULL ELSE proof END ' +
        "WHERE challenge=? AND proof IS NOT NULL AND tries<5 AND issued>? AND delivery='accepted' " +
        'AND EXISTS(SELECT 1 FROM crm_record m WHERE ' +
        active +
        ' AND m.ident=crm_access.login AND ' +
        memberAddress +
        '=?) RETURNING session IS NOT NULL AS accepted',
      proof,
      digest(session),
      proof,
      now + sessionSeconds * 1000,
      proof,
      key,
      now - otpSeconds * 1000,
      email,
    ),
  );
  return grant.rows[0]?.accepted === 1 ? session : null;
}
export async function identify(db, session, now = Date.now()) {
  if (!validToken(session)) return null;
  const { rows } = await db.execute(
    q(
      "SELECT a.login,json_extract(m.payload,'$.role') AS role FROM crm_access a JOIN crm_record m ON m.ident=a.login WHERE " +
        active +
        ' AND a.session=? AND a.expires>?',
      digest(session),
      now,
    ),
  );
  return rows[0] || null;
}
export async function signOut(db, session) {
  if (validToken(session))
    await db.execute(q('UPDATE crm_access SET session=NULL,expires=NULL WHERE session=?', digest(session)));
}
