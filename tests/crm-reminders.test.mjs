import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import { syncReminders } from '../src/lib/crm/reminders.mjs';

const now = Date.parse('2027-02-05T01:00:00Z');
const minute = 60_000;
const env = {
  CRM_REMINDER_FROM: 'crm@nexbodyfit.com',
  CRM_EMAIL_ENABLED: 'true',
  VERCEL_ENV: 'production',
  OUTREACH_DATABASE_URL: 'libsql://synthetic.example',
  CRM_NOTIFICATION_MODE: 'all',
};

function fixture(t) {
  const db = createClient({ url: 'file::memory:' });
  t.after(() => db.close());
  const customer = {
    id: 'example&buyer',
    name: 'Buyer Studio',
    zone: 'Asia/Dubai',
    owner: 'A',
    email: 'never@example.com',
    status: '待我方回复',
  };
  const meeting = {
    id: 'm1',
    customerId: customer.id,
    title: 'X60 Demo',
    start: '2027-02-08T10:00:00Z',
    mode: '线上',
    minutes: 45,
    status: '已确认',
    place: 'https://meeting.example/x60',
    note: 'private account note',
  };
  const data = {
    members: ['A', 'B'].map((name) => ({
      name,
      email: name + '@nexbodyfit.com',
      active: true,
      notify: true,
    })),
    customers: [customer],
    meetings: [meeting],
    tasks: [],
  };
  const sent = [];
  const cancelled = [];
  const emails = {
    async send(mail, { idempotencyKey }) {
      const id = 'test-' + sent.length;
      sent.push({ ...mail, idempotencyKey, id });
      return { data: { id } };
    },
    async cancel(id) {
      cancelled.push(id);
      return { data: { id } };
    },
  };
  const run = (options = {}) => syncReminders(db, data, { now, env, emails, ...options });
  return { db, data, customer, meeting, run, emails, sent, cancelled };
}

test('meeting-only mode and the default suppress all assignment, reply and digest mail', async (t) => {
  for (const mode of [undefined, 'meetings']) {
    const { customer, data, db, meeting, run, sent, cancelled } = fixture(t);
    const options = {
      env: { ...env, CRM_NOTIFICATION_MODE: mode, CRM_REMINDER_ONLY_TO: 'A@nexbodyfit.com' },
      digest: true,
    };
    meeting.reminders = [30, 1440];
    meeting.owner = 'A';
    meeting.attendees = ['B', 'A'];
    data.meetings.push(
      { ...meeting, id: 'legacy', reminders: undefined },
      { ...meeting, id: 'ignored', reminders: [] },
      { ...meeting, id: 'past', start: new Date(now - minute).toISOString() },
      { ...meeting, id: 'unconfirmed', status: '邀约中' },
    );
    data.tasks.push({ id: 't1', customerId: customer.id, due: '2027-02-01', owner: 'A', title: 'Task' });
    const first = await run(options);
    assert.equal(first.accepted, 1);
    assert.equal(first.scheduled, 2);
    assert.ok(sent.every((mail) => mail.to === 'a@nexbodyfit.com' && mail.subject.includes('会议')));
    customer.history = [{ at: new Date(now + minute).toISOString(), kind: '收到回信' }];
    customer.owner = 'B';
    await run({ ...options, now: now + 2 * minute });
    customer.owner = 'A';
    await run({ ...options, now: now + 3 * minute });
    assert.equal(sent.length, 3);
    assert.deepEqual(cancelled, []);
    assert.equal((await db.execute('SELECT * FROM crm_reminder_cursor')).rows.length, 0);
    meeting.status = '已取消';
    const cancel = await run({ ...options, now: now + 4 * minute });
    assert.equal(cancel.cancelled, 2);
    assert.equal(sent.length, 4);
    assert.match(sent.at(-1).subject, /会议取消/);
    assert.equal(sent.at(-1).to, 'a@nexbodyfit.com');
  }
});

test('local copies, non-production and invalid rollout settings do not contact a provider', async (t) => {
  const { db, run, sent, cancelled } = fixture(t);
  for (const invalid of [
    { VERCEL_ENV: 'preview' },
    { VERCEL_ENV: undefined },
    { VERCEL_ENV: 'development' },
    { OUTREACH_DATABASE_URL: 'file:copy.db' },
    { OUTREACH_DATABASE_URL: undefined },
    { CRM_NOTIFICATION_MODE: 'mistyped' },
    { CRM_REMINDER_ONLY_TO: 'external@example.com' },
    { CRM_REMINDER_ONLY_TO: '' },
  ]) {
    assert.equal((await run({ env: { ...env, ...invalid }, digest: true })).enabled, false);
  }
  assert.equal(sent.length + cancelled.length, 0);
  assert.equal((await db.execute("SELECT name FROM sqlite_master WHERE name LIKE 'crm_%'")).rows.length, 0);
});

test('switching to meetings leaves prior events alone and restarting all mode never replays paused activity', async (t) => {
  const { customer, data, db, run, sent } = fixture(t);
  data.meetings = [];
  await run();
  customer.history = [{ kind: '收到回信', at: new Date(now + minute).toISOString() }];
  await run({ now: now + 2 * minute });
  assert.equal(sent.length, 1);
  const original = (await db.execute('SELECT * FROM crm_reminder_outbox')).rows;
  customer.history.unshift({ kind: '收到回信', at: new Date(now + 3 * minute).toISOString() });
  customer.owner = 'B';
  await run({ now: now + 4 * minute, digest: true, env: { ...env, CRM_NOTIFICATION_MODE: 'meetings' } });
  assert.deepEqual((await db.execute('SELECT * FROM crm_reminder_outbox')).rows, original);
  await run({ now: now + 5 * minute });
  assert.equal(sent.length, 1);
});

test('only active opted-in internal members can receive CRM email', async (t) => {
  const { data, meeting, sent, run } = fixture(t);
  assert.equal((await run({ env: {} })).enabled, false);
  assert.equal((await run({ env: { ...env, VERCEL_ENV: 'preview' } })).enabled, false);
  assert.equal((await run({ env: { ...env, CRM_REMINDER_FROM: 'crm@external.example' } })).enabled, false);
  meeting.attendees = ['B', 'Buyer', 'External', 'Unknown', 'A', 'Disabled'];
  data.members.push(
    { name: 'Buyer', email: 'never@example.com', active: true, notify: true },
    { name: 'External', email: 'b@nexbodyfit.com,cc@example.com', active: true, notify: true },
    { name: 'Disabled', email: 'disabled@nexbodyfit.com', active: false, notify: true },
  );
  data.members[1].notify = false;
  const result = await run();
  assert.equal(result.skipped, 5);
  assert.equal(result.accepted, 1);
  assert.equal(result.scheduled, 2);
  assert.equal(sent.length, 3);
  for (const mail of sent) {
    assert.equal(mail.to, 'a@nexbodyfit.com');
    assert.match(mail.text, /18:00 \(Asia\/Shanghai\)/);
    assert.match(mail.text, /14:00 \(Asia\/Dubai\)/);
    assert.match(mail.text, /customer=example%26buyer/);
    assert.doesNotMatch(mail.text, /never@|private account note/);
  }
  assert.deepEqual(
    sent.map((m) => m.scheduledAt),
    [undefined, '2027-02-07T10:00:00.000Z', '2027-02-08T09:30:00.000Z'],
  );
  await run({ now: now + 2 * 1440 * minute });
  assert.equal(sent.length, 3);
});

test('meeting changes, delegation, reactivation, and opt-out reconcile the provider queue', async (t) => {
  const { meeting, sent, cancelled, customer, data, run } = fixture(t);
  await run();
  meeting.start = '2027-02-09T02:00:00Z';
  assert.equal((await run()).cancelled, 2);
  assert.deepEqual(cancelled, ['test-1', 'test-2']);
  customer.owner = 'B';
  assert.equal((await run()).scheduled, 2);
  assert.deepEqual(
    sent.slice(6).map((m) => m.to),
    Array(4).fill('b@nexbodyfit.com'),
  );
  assert.match(sent[9].subject, /新分配/);
  meeting.owner = 'A';
  await run();
  assert.equal(sent[10].to, 'a@nexbodyfit.com');
  assert.equal(new Set(sent.map((m) => m.idempotencyKey)).size, sent.length);
  meeting.status = '已取消';
  assert.equal((await run()).cancelled, 2);
  assert.match(sent.at(-1).subject, /会议取消/);
  assert.doesNotMatch(sent.at(-1).text, /meeting\.example/);
  assert.equal((await run()).accepted, 0);
  meeting.status = '已确认';
  assert.equal((await run()).scheduled, 2);
  data.members[0].notify = false;
  assert.equal((await run()).cancelled, 2);
  data.members[0].notify = true;
  assert.equal((await run()).scheduled, 2);
  meeting.status = '已完成';
  assert.equal((await run()).cancelled, 2);
  assert.equal((await run()).scheduled, 0);
});

test('skip elapsed offsets, opt-outs, invitations and dates outside the 30 day provider window', async (t) => {
  const { data, meeting, run, sent } = fixture(t);
  meeting.status = '邀约中';
  assert.equal((await run()).accepted, 0);
  meeting.status = '已确认';
  meeting.start = new Date(now + 32 * 1440 * minute).toISOString();
  assert.equal((await run()).scheduled, 0);
  assert.equal((await run({ now: now + 2 * 1440 * minute })).scheduled, 2);
  meeting.start = new Date(now + 31 * 1440 * minute + 20 * minute).toISOString();
  const result = await run({ now: now + 31 * 1440 * minute });
  assert.equal(result.cancelled, 1);
  assert.equal(result.scheduled, 0);
  assert.equal(result.accepted, 1);
  data.meetings.push({ ...meeting, id: 'other', reminders: [] });
  await run({ now: now + 31 * 1440 * minute });
  assert.equal(sent.length, 4);
});

test('provider retries reuse the same key, do not leak errors and fail closed outside the deduplication window', async (t) => {
  const { db, emails, run, sent } = fixture(t);
  const send = emails.send;
  const keys = [];
  emails.send = async (mail, options) => {
    keys.push(options.idempotencyKey);
    if (!mail.scheduledAt) return { error: { statusCode: 429, message: 'sensitive' } };
    throw Error('sensitive');
  };
  const first = await run();
  assert.equal(first.failed, 3);
  assert.doesNotMatch(JSON.stringify(first), /sensitive/);
  emails.send = send;
  await run({ now: now + minute / 2 });
  assert.equal(sent.length, 0);
  const retry = await run({ now: now + 2 * minute });
  assert.equal(retry.accepted, 1);
  assert.equal(retry.scheduled, 2);
  assert.deepEqual(
    sent.map((m) => m.idempotencyKey),
    keys,
  );
  await db.execute(
    "UPDATE crm_reminder_outbox SET state='dispatch', provider_id=null WHERE kind='before-30'",
  );
  assert.equal((await run({ now: now + 1500 * minute })).failed, 1);
  assert.equal(sent.length, 3);
});

test('a failed cancellation blocks replacement until a successful retry; explicit shutdown withdraws all schedules', async (t) => {
  const { run, emails, meeting, sent } = fixture(t);
  await run();
  const cancel = emails.cancel;
  emails.cancel = async () => ({ error: { statusCode: 500 } });
  meeting.place = 'new';
  assert.equal((await run()).failed, 2);
  assert.equal(sent.length, 3);
  emails.cancel = cancel;
  const retry = await run();
  assert.equal(retry.cancelled, 2);
  assert.equal(retry.scheduled, 2);
  assert.equal((await run({ env: { ...env, CRM_EMAIL_ENABLED: 'false' } })).cancelled, 2);
});

test('digest is once per Beijing day per owner, skips empty lists and never includes another member’s tasks', async (t) => {
  const { run, data, meeting, customer, sent } = fixture(t);
  meeting.start = '2027-02-04T08:00:00Z';
  data.tasks.push({
    id: 't1',
    customerId: customer.id,
    owner: 'B',
    title: 'Send quote',
    due: '2027-02-04',
    done: false,
  });
  await run({ digest: true, now: now - 120 * minute });
  assert.equal(sent.length, 0);
  assert.equal((await run({ digest: true })).accepted, 2);
  assert.match(sent[0].text, /待回复/);
  assert.match(sent[0].text, /待更新会议结果/);
  assert.doesNotMatch(sent[0].text, /Send quote/);
  assert.match(sent[1].text, /Send quote/);
  customer.status = '等客户回复';
  await run();
  assert.equal((await run({ digest: true })).accepted, 0);
  data.tasks[0].done = true;
  assert.equal((await run({ digest: true, now: now + 1440 * minute })).accepted, 1);
});

test('overlapping writes coalesce and reload an authoritative workspace before releasing the lock', async (t) => {
  const { db, data, run, emails, meeting, sent, cancelled } = fixture(t);
  let passes = 0;
  let busy;
  const loader = async () => {
    const copy = structuredClone(data);
    if (++passes === 1) {
      meeting.status = '已完成';
      busy = await run();
    }
    return copy;
  };
  await syncReminders(db, loader, { env, now, emails });
  assert.equal(busy.busy, true);
  assert.equal(passes, 2);
  assert.equal(sent.length, 0);
  assert.equal(cancelled.length, 0);
  assert.equal((await run()).scheduled, 0);
});

test('blocked accounts are excluded, and a failed cancellation can be retried without duplicate notices', async (t) => {
  const { customer, meeting, emails, sent, run } = fixture(t);
  await run();
  const cancel = emails.cancel;
  emails.cancel = async () => ({ error: { statusCode: 429 } });
  meeting.status = '已取消';
  assert.equal((await run()).failed, 2);
  emails.cancel = cancel;
  assert.equal((await run()).accepted, 1);
  assert.equal((await run()).accepted, 0);
  meeting.status = '已确认';
  assert.equal((await run()).accepted, 1);
  customer.status = '已停联';
  assert.equal((await run({ digest: true })).cancelled, 2);
  assert.equal(sent.length, 7);
});

test('reply and assignment alerts establish a baseline, ignore historical imports and emit only new actionable events', async (t) => {
  const { sent, run, data, customer } = fixture(t);
  data.meetings = [];
  const event = (ms, kind = '收到回信') => ({
    at: new Date(now + ms).toISOString(),
    kind,
    text: 'private mail body',
  });
  customer.history = [event(-minute)];
  assert.equal((await run()).accepted, 0);
  customer.history.push(
    event(0),
    event(-100),
    event(1000, '历史回信'),
    event(2000, '自动回复'),
    event(3000, '工单通知'),
  );
  assert.equal((await run({ now: now + minute })).accepted, 0);
  customer.history.push(event(5000), event(6000));
  await run({ now: now + minute * 2 });
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /新回复/);
  assert.equal(sent[0].to, 'a@nexbodyfit.com');
  assert.doesNotMatch(JSON.stringify(sent[0]), /private mail body|never@/);
  customer.name = 'Renamed company';
  assert.equal((await run({ now: now + minute * 3 })).accepted, 0);
  customer.owner = 'B';
  assert.equal((await run({ now: now + minute * 4 })).accepted, 1);
  assert.equal(sent[1].to, 'b@nexbodyfit.com');
  assert.match(sent[1].subject, /分配/);
  customer.history.push(event(4 * minute));
  assert.equal((await run({ now: now + minute * 5 })).accepted, 1);
  assert.equal(sent[2].to, 'b@nexbodyfit.com');
  assert.match(sent[2].subject, /新回复/);
  customer.status = '等客户回复';
  customer.history.push(event(5 * minute));
  assert.equal((await run({ now: now + minute * 6 })).accepted, 0);
  customer.status = '待我方回复';
  assert.equal((await run({ now: now + minute * 7 })).accepted, 0);
});

test('no backlog on opt-in or feature activation, no notices to stopped or unassigned accounts', async (t) => {
  const { run, data, customer, sent } = fixture(t);
  data.meetings = [];
  customer.history = [];
  await run();
  const poll = async (n) => {
    customer.history.unshift({ at: new Date(now + n * minute - 1).toISOString(), kind: '收到回信' });
    return run({ now: now + n * minute });
  };
  customer.owner = '';
  await poll(1);
  customer.owner = 'B';
  data.members[1].notify = false;
  await poll(2);
  data.members[1].notify = true;
  await run({ now: now + 3 * minute });
  customer.status = '已停联';
  customer.owner = 'A';
  await poll(4);
  await run({ now: now + 5 * minute, env: { ...env, CRM_EMAIL_ENABLED: 'false' } });
  customer.owner = 'B';
  customer.status = '待我方回复';
  await poll(6);
  assert.equal(sent.length, 0);
  await poll(7);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'b@nexbodyfit.com');
});

test('retrying a failed assignment uses one event id and a subsequent handoff creates a new one', async (t) => {
  const { run, data, emails, sent } = fixture(t);
  data.meetings = [];
  await run();
  const c = { ...data.customers[0], id: 'new', created: '2027-02-05', owner: 'B' };
  data.customers.push(c);
  const send = emails.send;
  let key;
  emails.send = async (mail, options) => {
    key = options.idempotencyKey;
    return { error: { statusCode: 429 } };
  };
  assert.equal((await run({ now: now + minute })).failed, 1);
  emails.send = send;
  assert.equal((await run({ now: now + minute * 3 })).accepted, 1);
  assert.equal(sent[0].idempotencyKey, key);
  c.owner = 'A';
  await run({ now: now + minute * 4 });
  c.owner = 'B';
  await run({ now: now + minute * 5 });
  assert.deepEqual(
    sent.map((m) => m.to),
    ['b@nexbodyfit.com', 'a@nexbodyfit.com', 'b@nexbodyfit.com'],
  );
  assert.notEqual(sent[2].idempotencyKey, key);
});
