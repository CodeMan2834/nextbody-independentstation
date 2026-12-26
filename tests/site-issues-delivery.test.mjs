import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import { checkDelivery, sendNotification } from '../src/lib/site-issues/delivery.mjs';

const issue = {
  issueId: 'a'.repeat(64),
  description: '示例问题 <button> & 说明',
  pageUrl: 'https://nexbodyfit.com/distributors',
  commits: 'https://github.com/CodeMan2834/nextbody-independentstation/commit/abcdef0',
  suggestion: '仅用模拟数据测试排版',
};
const start = Date.UTC(2026, 11, 26);
const success = { data: { id: 'fake-provider-id' }, error: null };
const rejected = { data: null, error: { statusCode: 422, message: 'private error details' } };

function fixture(t, response = () => success) {
  const db = createClient({ url: 'file::memory:' });
  t.after(() => db.close());
  const calls = [];
  const options = {
    now: start,
    resend: { emails: { async send(payload, request) {
      calls.push({ payload, request });
      return response(calls.length);
    } } },
  };
  return { db, options, calls };
}

test('check is read-only on a fresh database and missing configuration fails closed', async t => {
  const { db, options, calls } = fixture(t);
  await db.execute('PRAGMA query_only=ON');
  assert.equal((await checkDelivery(db, issue.issueId, options)).status, 'ready');
  assert.equal((await sendNotification(db, issue, options)).status, 'unconfigured');
  assert.equal((await sendNotification(null, issue, options)).status, 'unconfigured');
  assert.equal((await checkDelivery(db, issue.issueId, { resend: {} })).status, 'unconfigured');
  assert.equal((await db.execute("SELECT name FROM sqlite_master WHERE type='table'")).rows.length, 0);
  assert.equal(calls.length, 0);
});

test('notification uses only the fixed addresses and retains no content or contacts', async t => {
  const { db, options, calls } = fixture(t);
  const first = await sendNotification(db, { ...issue, to: 'recipient@example.com', bcc: 'bcc@example.com' }, options);
  assert.equal(first.status, 'accepted');
  assert.equal(first.notifiedAt, new Date(start).toISOString());
  const { payload, request } = calls[0];
  assert.equal(payload.from, 'info@nexbodyfit.com');
  assert.equal(payload.to, 'lynn@nexbodyfit.com');
  assert.deepEqual(Object.keys(payload).sort(), ['from', 'subject', 'text', 'to']);
  assert.equal(request.idempotencyKey, 'website-issue/' + issue.issueId);
  for (const field of Object.values(issue)) assert.ok(payload.text.includes(field));
  const later = { ...options, now: start + 40 * 86400000 };
  const duplicate = await sendNotification(db, { ...issue, suggestion: '新建议' }, later);
  assert.equal(duplicate.status, 'duplicate');
  assert.equal(duplicate.notifiedAt, first.notifiedAt);
  await db.execute('PRAGMA query_only=ON');
  assert.deepEqual(await checkDelivery(db, issue.issueId, later), duplicate);
  assert.equal(calls.length, 1);
  const tables = await db.execute("SELECT name FROM sqlite_master WHERE type='table'");
  assert.deepEqual(tables.rows.map(row => row.name), ['website_issue_notifications']);
  const stored = (await db.execute('SELECT * FROM website_issue_notifications')).rows;
  assert.deepEqual(Object.keys(stored[0]).sort(), ['accepted_ms', 'attempt', 'issue_id', 'started_ms', 'state']);
});

test('concurrent attempts claim one slot; stale pending calls are never re-sent', async t => {
  const deliver = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const { db, options, calls } = fixture(t, () => {
    entered.resolve();
    return deliver.promise;
  });
  const sending = sendNotification(db, issue, options);
  await entered.promise;
  const rest = await Promise.all(Array.from({ length: 12 }, () => sendNotification(db, issue, options)));
  assert.ok(rest.every(r => r.status === 'pending'));
  assert.equal((await checkDelivery(db, issue.issueId, options)).status, 'pending');
  const later = { ...options, now: start + 86400000 };
  assert.equal((await sendNotification(db, issue, later)).status, 'uncertain');
  assert.equal(calls.length, 1);
  deliver.resolve(success);
  assert.equal((await sending).status, 'accepted');
});

test('only a definite rejection can be explicitly retried', async t => {
  const { db, options, calls } = fixture(t, n => n === 1 ? rejected : success);
  const result = await sendNotification(db, issue, options);
  assert.equal(result.status, 'failed');
  assert.ok(!JSON.stringify(result).includes('private'));
  assert.equal((await checkDelivery(db, issue.issueId, options)).status, 'ready');
  assert.equal(calls.length, 1);
  assert.equal((await sendNotification(db, issue, options)).status, 'accepted');
  assert.equal((await sendNotification(db, issue, options)).status, 'duplicate');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].request.idempotencyKey, calls[1].request.idempotencyKey);
});

test('missing acknowledgement, transport failures and conflicts require investigation', async t => {
  const replies = [() => { throw Error('private'); }, () => ({}),
    ...[null, 409, 500].map(statusCode => () => ({ data: null, error: { statusCode } }))];
  const { db, options, calls } = fixture(t, n => replies[n - 1]());
  for (let i = 0; i < replies.length; i++) {
    const item = { ...issue, issueId: String(i).repeat(64) };
    const first = await sendNotification(db, item, options);
    assert.equal(first.status, 'uncertain');
    assert.ok(!JSON.stringify(first).includes('private'));
    assert.equal((await sendNotification(db, item, options)).status, 'uncertain');
  }
  assert.equal(calls.length, replies.length);
});

test('losing the database acknowledgement after send leaves an unretryable claim', async t => {
  const { db, options, calls } = fixture(t);
  const interrupted = { batch: db.batch.bind(db), execute: async () => { throw Error('write failed'); } };
  assert.equal((await sendNotification(interrupted, issue, options)).status, 'uncertain');
  assert.equal((await sendNotification(db, issue, options)).status, 'pending');
  assert.equal(calls.length, 1);
});

test('limit counts all attempts across issues over a rolling hour, including failed retries', async t => {
  const { db, options, calls } = fixture(t, () => rejected);
  for (let i = 0; i < 10; i++) {
    const item = { ...issue, issueId: String(i % 2).repeat(64) };
    assert.equal((await sendNotification(db, item, options)).status, 'failed');
  }
  const stillLimited = { ...options, now: start + 3599999 };
  assert.equal((await checkDelivery(db, issue.issueId, stillLimited)).status, 'limited');
  assert.equal((await sendNotification(db, issue, stillLimited)).status, 'limited');
  assert.equal(calls.length, 10);
  assert.equal((await sendNotification(db, issue, { ...options, now: start + 3600000 })).status, 'failed');
  assert.equal(calls.length, 11);
});
