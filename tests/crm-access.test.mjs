import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@libsql/client/sqlite3';
import {
  dispatchCode,
  emailAddress,
  identify,
  otpSeconds,
  prepareCode,
  sessionSeconds,
  signOut,
  validToken,
  verifyCode,
} from '../src/lib/crm/access.mjs';
import { initialize } from '../src/lib/crm/workspace.mjs';
import { insertRow } from '../src/lib/outreach/store.mjs';
import { receive } from '../src/lib/outreach/conversation.mjs';

const start = Date.parse('2026-12-20T08:00:00Z');
const minute = 60_000,
  hour = 60 * minute;
const sender = 'test-mailer@nexbodyfit.com';
const admin = {
  login: '910000000000000001',
  name: 'Test manager',
  email: 'manager-test@nexbodyfit.com',
  role: 'admin',
  active: true,
  notify: false,
};
const seller = {
  login: '910000000000000002',
  name: 'Test salesperson',
  email: 'seller-test@nexbodyfit.com',
  role: 'sales',
  active: true,
  notify: true,
};
const secret = randomBytes(32).toString('hex');
const schema = readFileSync(new URL('../db/outreach.sql', import.meta.url), 'utf8');
const statement = (sql, ...args) => ({ sql, args });
const memberRow = (m) =>
  statement("INSERT INTO crm_record(kind,ident,payload) VALUES('members',?,?)", m.login, JSON.stringify(m));
const changeMember = (db, m) =>
  db.execute(
    statement("UPDATE crm_record SET payload=? WHERE kind='members' AND ident=?", JSON.stringify(m), m.login),
  );

// Real access tables and triggers, but no persistent files, external auth services or mail clients.
async function fixture(t) {
  const db = createClient({ url: ':memory:' });
  t.after(() => db.close());
  await db.executeMultiple(schema);
  await initialize(db, admin);
  await db.execute(memberRow(seller));
  const messages = [];
  const emails = {
    send: async (mail, options) => {
      messages.push({ mail, options });
      return { data: { id: String(messages.length) } };
    },
  };
  async function issue(member = admin, at = start) {
    const req = await prepareCode(db, member.email, secret, at);
    assert.ok(req.delivery);
    await dispatchCode(db, req, sender, emails);
    return req;
  }
  return { db, issue, messages, emails };
}
const verify = (db, req, at = start) =>
  verifyCode(db, req.challenge, req.delivery.email, req.delivery.code, secret, at);

test('an accepted login email grants exactly one session, which logout immediately revokes', async (t) => {
  const { db, emails, messages } = await fixture(t);
  const req = await prepareCode(db, '  ' + admin.email.toUpperCase() + '  ', secret, start);
  assert.equal(validToken(req.challenge), true);
  assert.equal(req.delivery.email, admin.email);
  assert.match(req.delivery.code, /^\d{8}$/);
  assert.equal(await verify(db, req), null);
  await dispatchCode(db, req, sender, emails);
  assert.equal(messages.length, 1);
  const { mail, options } = messages[0];
  assert.equal(mail.to, admin.email);
  assert.equal(mail.subject, 'NEXBODY CRM · 登录验证码');
  assert.ok(mail.text.includes(req.delivery.code));
  assert.ok(!JSON.stringify(messages).includes(req.challenge));
  assert.match(options.idempotencyKey, /^crm-login-/);
  const grants = await Promise.all([verify(db, req), verify(db, req)]);
  assert.equal(grants.filter(Boolean).length, 1);
  const session = grants.find(Boolean);
  assert.ok(validToken(session));
  assert.deepEqual({ ...(await identify(db, session, start)) }, { login: admin.login, role: 'admin' });
  assert.equal(await verify(db, req, start + minute), null);
  const row = (await db.execute('SELECT * FROM crm_access')).rows[0];
  assert.equal(row.proof, null);
  assert.notEqual(row.session, session);
  assert.notEqual(row.challenge, req.challenge);
  await signOut(db, session);
  assert.equal(await identify(db, session, start + minute), null);
  assert.equal(await verify(db, req, start + minute), null);
});

test('unknown and inactive users cannot request mail or use a grant', async (t) => {
  const { db, emails, messages } = await fixture(t);
  await changeMember(db, { ...seller, active: false });
  for (const email of [
    seller.email,
    'not-enrolled@nexbodyfit.com',
    'test@example.test',
    'foo@nexbodyfit.com.example',
    'foo@nexbodyfit.com\r\nCc: a@example.test',
    'bad..box@nexbodyfit.com',
    '',
    null,
  ]) {
    const req = await prepareCode(db, email, secret, start);
    assert.deepEqual(Object.keys(req), ['challenge']);
    assert.ok(validToken(req.challenge));
    await dispatchCode(db, req, sender, emails);
    assert.equal(await verifyCode(db, req.challenge, email, '00000000', secret, start), null);
  }
  assert.equal(messages.length, 0);
  assert.equal((await db.execute('SELECT COUNT(*) n FROM crm_access')).rows[0].n, 0);
  assert.equal(emailAddress('member@example.test'), '');
  await assert.rejects(prepareCode(db, admin.email, 'too-short', start));
});

test('codes stay bound to the original email, secret, and browser challenge', async (t) => {
  const { db, issue } = await fixture(t);
  const req = await issue(seller);
  const code = req.delivery.code;
  assert.equal(await verifyCode(db, req.challenge, admin.email, code, secret, start), null);
  assert.equal(
    await verifyCode(db, randomBytes(32).toString('hex'), seller.email, code, secret, start),
    null,
  );
  assert.equal(await verifyCode(db, req.challenge, seller.email, code, secret + '2', start), null);
  assert.equal(await verifyCode(db, req.challenge, seller.email, Number(code), secret, start), null);
  assert.equal(await identify(db, req.challenge, start), null);
  const session = await verify(db, req);
  assert.deepEqual({ ...(await identify(db, session, start)) }, { login: seller.login, role: 'sales' });
});

test('the fifth wrong code closes the challenge but a later fresh code still works', async (t) => {
  const { db, issue } = await fixture(t);
  const req = await issue(),
    wrong = req.delivery.code === '00000000' ? '00000001' : '00000000';
  for (let i = 1; i <= 5; i++) {
    assert.equal(await verifyCode(db, req.challenge, admin.email, wrong, secret, start + i), null);
    const row = (await db.execute('SELECT tries,proof FROM crm_access')).rows[0];
    assert.equal(row.tries, i);
    assert.equal(row.proof === null, i === 5);
  }
  assert.equal(await verify(db, req, start + 6), null);
  const next = await issue(admin, start + minute);
  assert.ok(await verify(db, next, start + minute));
});

test('OTP expires after ten minutes and the eight-hour session expires from verification time', async (t) => {
  const { db, issue } = await fixture(t);
  assert.equal(otpSeconds, 600);
  assert.equal(sessionSeconds, 8 * 3600);
  const expired = await issue(),
    valid = await issue(seller);
  const deadline = start + otpSeconds * 1000;
  assert.equal(await verify(db, expired, deadline), null);
  const session = await verify(db, valid, deadline - 1);
  assert.ok(session);
  const expires = deadline - 1 + sessionSeconds * 1000;
  assert.ok(await identify(db, session, expires - 1));
  assert.equal(await identify(db, session, expires), null);
});

test('failed delivery and sender misconfiguration discard the reserved proof', async (t) => {
  const { db, emails, messages } = await fixture(t);
  const req = await prepareCode(db, admin.email, secret, start);
  await assert.rejects(
    dispatchCode(db, req, sender, { send: async () => ({ error: { message: 'mock error' } }) }),
  );
  assert.equal(await verify(db, req), null);
  const bad = await prepareCode(db, seller.email, secret, start);
  await assert.rejects(dispatchCode(db, bad, 'invalid@example.test', emails));
  assert.equal(messages.length, 0);
  assert.equal(await verify(db, bad), null);
  assert.equal(
    (await db.execute("SELECT count(*) n FROM crm_access WHERE delivery='failed' AND proof IS NULL")).rows[0]
      .n,
    2,
  );
});

test('duplicate clicks reserve only one delivery, with per-member minute and hour limits', async (t) => {
  const { db } = await fixture(t);
  const reserve = (at) => prepareCode(db, admin.email, secret, start + at);
  const duplicate = await Promise.all([reserve(0), reserve(0)]);
  assert.equal(duplicate.filter((r) => r.delivery).length, 1);
  assert.ok(!(await reserve(minute - 1)).delivery);
  for (let i = 1; i < 6; i++) assert.ok((await reserve(i * minute)).delivery);
  assert.ok(!(await reserve(6 * minute)).delivery);
  assert.ok((await prepareCode(db, seller.email, secret, start + 6 * minute)).delivery);
  assert.ok((await reserve(hour)).delivery);
});

test('the whole team shares hourly and rolling daily caps', async (t) => {
  const { db } = await fixture(t);
  const staff = Array.from({ length: 5 }, (_, i) => ({
    ...seller,
    login: '55' + i,
    name: 'Staff ' + i,
    email: 'staff' + i + '@nexbodyfit.com',
  }));
  await db.batch(staff.map(memberRow), 'write');
  const reserve = async (i, at) => !!(await prepareCode(db, staff[i].email, secret, start + at)).delivery;
  for (let h = 0; h < 3; h++) {
    for (let m = 0; m < (h === 2 ? 3 : 6); m++) {
      for (let i = 0; i < 4; i++) assert.ok(await reserve(i, h * hour + m * minute));
    }
    assert.equal(await reserve(4, h * hour + 10 * minute), false);
  }
  assert.equal(await reserve(4, 23 * hour), false);
  assert.equal(await reserve(4, 24 * hour + 1), true);
});

for (const [change, patch] of [
  ['new email', { email: 'new-test@nexbodyfit.com' }],
  ['deactivation', { active: false }],
  ['role change', { role: 'admin' }],
]) {
  test(
    change + ' revokes both open sessions and undelivered or unredeemed codes, even after undo',
    async (t) => {
      const { db, issue, emails } = await fixture(t);
      const session = await verify(db, await issue(seller));
      assert.ok(session);
      const pending = await issue(seller, start + minute);
      const late = await prepareCode(db, seller.email, secret, start + 2 * minute);
      const unrelated = await verify(db, await issue(admin, start + 2 * minute), start + 2 * minute);
      await changeMember(db, { ...seller, ...patch });
      await changeMember(db, seller);
      const now = start + 2 * minute;
      assert.equal(await identify(db, session, now), null);
      assert.equal(await verify(db, pending, now), null);
      await dispatchCode(db, late, sender, emails);
      assert.equal(await verify(db, late, now), null);
      assert.ok(await identify(db, unrelated, now));
      assert.ok((await prepareCode(db, seller.email, secret, now)).delivery);
    },
  );
}

test('notification preferences do not revoke a valid session, replacing a member does', async (t) => {
  const { db, issue } = await fixture(t);
  const session = await verify(db, await issue());
  await changeMember(db, { ...admin, notify: true });
  assert.ok(await identify(db, session, start));
  await db.execute(
    statement("INSERT OR REPLACE INTO crm_record VALUES('members',?,?)", admin.login, JSON.stringify(admin)),
  );
  assert.equal(await identify(db, session, start), null);
});

test('internal login and calendar mail never enter a customer thread or its contact links', async (t) => {
  const { db, issue, messages } = await fixture(t);
  await issue();
  const inbound = messages[0].mail;
  const ref = '<fake-first@example.test>',
    company = 'demo.example';
  await db.execute(
    insertRow(
      {
        domain: company,
        company: 'Synthetic',
        business_email: 'contact@demo.example',
        subject: 'X60 appointment',
        message_id: ref,
      },
      { owner: 'Test manager' },
      'sent',
      '2026-12-18',
    ),
  );
  const envelope = (address) => ({ value: [{ address }] });
  const base = {
    from: envelope(sender),
    to: envelope(admin.email),
    inReplyTo: ref,
    date: new Date(start),
    headers: new Map(),
  };
  for (const [i, mail] of [
    inbound,
    { subject: 'NEXBODY CRM · 会议确认 · X60 appointment', text: 'Internal reminder' },
  ].entries()) {
    await receive(
      db,
      { ...base, subject: mail.subject, text: mail.text, messageId: '<notice-' + i + '@example.test>' },
      Buffer.from('synthetic message'),
    );
    // The parser only indexes sent copies with this sender. This is a local mail object, never delivered.
    await receive(
      db,
      {
        ...base,
        from: envelope('LING@nexbodyfit.com'),
        subject: mail.subject,
        text: mail.text,
        messageId: '<sent-' + i + '@example.test>',
      },
      Buffer.from('synthetic sent copy'),
      'out',
    );
  }
  for (const table of ['outreach_received', 'outreach_mail_links', 'outreach_history']) {
    assert.equal((await db.execute('SELECT COUNT(*) n FROM ' + table)).rows[0].n, 0);
  }
  await receive(
    db,
    {
      ...base,
      from: envelope('contact@demo.example'),
      subject: 'Re: X60 appointment',
      text: 'Please send a proposal',
      messageId: '<external@example.test>',
    },
    Buffer.from('synthetic reply'),
  );
  assert.equal((await db.execute('SELECT domain FROM outreach_received')).rows[0].domain, company);
  await receive(
    db,
    {
      ...base,
      from: envelope('ling@nexbodyfit.com'),
      subject: 'Fwd: X60 appointment',
      text: 'Please follow up',
      messageId: '<manual@example.test>',
    },
    Buffer.from('synthetic internal forward'),
    'out',
  );
  assert.equal(
    (await db.execute("SELECT COUNT(*) n FROM outreach_received WHERE kind='内部转交'")).rows[0].n,
    1,
  );
});
