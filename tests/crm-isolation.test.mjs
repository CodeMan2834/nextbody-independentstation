import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';
import { build } from 'esbuild';
import { initialize, load, save, scope } from '../src/lib/crm/workspace.mjs';
import { insertRow, freshProgress } from '../src/lib/outreach/store.mjs';

const { outputFiles } = await build({
  stdin: {
    contents: "export * from './operations';export * from './source';export * from '../lib/crm/service.mjs'",
    resolveDir: fileURLToPath(new URL('../src/crm/', import.meta.url)),
  },
  format: 'esm',
  platform: 'node',
  bundle: true,
  write: false,
  plugins: [
    {
      name: 'native-node-dependencies',
      setup(b) {
        b.onResolve({ filter: /^(@libsql\/client|resend|zod)$/ }, ({ path }) => ({
          path: import.meta.resolve(path),
          external: true,
        }));
      },
    },
  ],
});
const { snapshot, changes, workspace, reconcile } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
);
const [boss, alice, bob] = ['Boss', 'Alice', 'Bob'].map((name, i) => ({
  login: String(201 + i),
  name,
  email: name.toLowerCase() + '@nexbodyfit.com',
  role: i ? 'sales' : 'admin',
  active: true,
  notify: false,
}));
const company = (person) => person.name.toLowerCase() + '.example';
const member = (value) => ({ type: 'members', id: value.login, value });
const issue = (type, value) => ({ type, id: value.id, value });
const work = (owner, customerId = company(alice)) => ({
  id: randomUUID(),
  customerId,
  owner: owner.name,
  title: '内部联系',
  done: false,
  due: '2099-01-05',
});
const offer = (person) => ({
  id: randomUUID(),
  customerId: company(person),
  title: person.name + ' 报价',
  product: 'X60',
  qualification: '明确询盘',
  created: '2026-02-02',
  value: 15000,
  closeDate: '2026-04-30',
  stage: '商务洽谈',
});
const demo = (person) => ({
  id: randomUUID(),
  customerId: company(person),
  title: person.name + ' 演示',
  owner: person.name,
  start: '2099-01-01T10:00:00Z',
  status: '已确认',
  minutes: 30,
  note: person.name + ' 内部纪要',
  place: 'Room',
  mode: '现场',
});
async function team(t) {
  const db = createClient({ url: ':memory:' });
  t.after(() => db.close());
  await db.executeMultiple(readFileSync(new URL('../db/outreach.sql', import.meta.url), 'utf8'));
  for (const seller of [alice, bob]) {
    const domain = company(seller);
    await db.execute(
      insertRow(
        {
          company: seller.name + ' 客户',
          domain,
          business_email: 'hi@' + domain,
          country: 'UAE',
          added: '2026-01-03',
        },
        { ...freshProgress, owner: seller.name },
        'draft',
        '2026-01-03',
      ),
    );
    await db.execute({
      sql: 'INSERT INTO outreach_received VALUES(?,?,?,?,?,?)',
      args: [randomUUID(), domain, '2026-02-02T08:00:00Z', '销售已回信', seller.name + ' 私密邮件', 'Hello'],
    });
  }
  await initialize(db, boss);
  const read = async (user) => scope(await load(db, snapshot), user.login);
  const submit = async (user, ops, version) =>
    save(db, user.login, { version: version ?? (await read(user)).version, ops }, snapshot);
  await submit(boss, [member(alice), member(bob)]);
  return { db, read, submit };
}

test('two sellers can each save through the browser diff while hidden member IDs remain blank', async (t) => {
  const { read, submit } = await team(t);
  for (const seller of [alice, bob]) {
    const { data, version } = await read(seller);
    assert.equal(data.members.filter((m) => !m.login && !m.email).length, 2);
    assert.deepEqual(
      data.customers.map((c) => c.id),
      [company(seller)],
    );
    const next = structuredClone(data);
    next.customers[0].grade = 'A';
    next.customers[0].history.unshift({ kind: '电话', at: '', text: '联系采购' });
    const ops = changes(data, next);
    assert.deepEqual(
      ops.map((op) => op.type),
      ['customers'],
    );
    await submit(seller, ops, version);
    assert.equal((await read(seller)).data.customers[0].grade, 'A');
  }
  assert.equal((await read(boss)).data.customers.filter((c) => c.grade === 'A').length, 2);
});

test('other sales records are withheld, and edits, reassignment and partial batches fail atomically', async (t) => {
  const { read, submit } = await team(t);
  const deal = offer(bob),
    task = work(bob, company(bob)),
    meeting = demo(bob);
  await submit(bob, [issue('deals', deal), issue('tasks', task), issue('meetings', meeting)]);
  const own = await read(alice);
  assert.doesNotMatch(JSON.stringify(own), /bob\.example|Bob (私密邮件|报价|演示|内部纪要)/);
  const all = (await read(boss)).data;
  assert.match(JSON.stringify(all), /Bob 私密邮件/);
  assert.equal(all.deals.length, 1);
  const next = structuredClone(all);
  next.customers.find((c) => c.id === company(bob)).owner = alice.name;
  const [claim] = changes(all, next);
  const self = structuredClone(own.data);
  self.customers[0].owner = bob.name;
  for (const op of [
    claim,
    changes(own.data, self)[0],
    member({ ...alice, role: 'admin' }),
    issue('deals', { ...deal, value: 2 }),
    issue('meetings', { ...meeting, owner: alice.name }),
    { type: 'tasks', id: task.id, value: null },
    issue('tasks', work(alice, company(bob))),
    { type: 'release', id: company(bob), value: '移交' },
  ]) {
    await assert.rejects(submit(alice, [op]), { status: 403 });
  }
  await assert.rejects(submit(alice, [issue('tasks', work(alice)), claim]), { status: 403 });
  assert.deepEqual(await read(alice), own);
  assert.deepEqual((await read(boss)).data, all);
});

test('a demotion drops admin visibility immediately and invalidates old writes, deactivation blocks both', async (t) => {
  const { read, submit } = await team(t);
  await submit(boss, [member({ ...alice, role: 'admin' })]);
  const promoted = await read(alice);
  assert.equal(promoted.data.customers.length, 2);
  await submit(boss, [member(alice)]);
  const denied = [member({ ...bob, role: 'admin' })];
  await assert.rejects(submit(alice, denied, promoted.version), { status: 409 });
  await assert.rejects(submit(alice, denied), { status: 403 });
  const own = await read(alice);
  assert.equal(own.data.canManage, false);
  assert.equal(own.data.customers.length, 1);
  const { data } = await read(boss);
  const next = structuredClone(data);
  next.customers.find((c) => c.id === company(alice)).owner = bob.name;
  next.members.find((m) => m.login === alice.login).active = false;
  await submit(boss, changes(data, next));
  await assert.rejects(read(alice), { status: 403 });
  await assert.rejects(submit(alice, [issue('tasks', work(alice))], own.version), { status: 403 });
  assert.equal((await read(bob)).data.customers.length, 2);
});

test('partial customer transfer revokes former seller assignments and keeps third-party work and history', async (t) => {
  const { read, submit } = await team(t);
  const task = work(alice),
    finished = { ...work(alice), done: true },
    shared = work(boss);
  const meeting = { ...demo(alice), attendees: [boss.name, bob.name] };
  const external = { ...demo(alice), owner: boss.name, attendees: [alice.name] };
  await submit(boss, [
    ...[task, finished, shared].map((v) => issue('tasks', v)),
    ...[meeting, external].map((v) => issue('meetings', v)),
  ]);
  const prior = await read(alice);
  const { data } = await read(boss);
  const next = structuredClone(data);
  next.customers.find((c) => c.id === company(alice)).owner = bob.name;
  const only = changes(data, next);
  assert.equal(only.length, 1);
  await submit(boss, only);
  assert.deepEqual((await read(alice)).collab, []);
  assert.deepEqual((await read(alice)).data.customers, []);
  await assert.rejects(submit(alice, [issue('tasks', task)], prior.version), { status: 409 });
  const moved = (await read(bob)).data;
  assert.equal(moved.tasks.find((x) => x.id === task.id).owner, bob.name);
  assert.equal(moved.tasks.find((x) => x.id === shared.id).owner, boss.name);
  assert.equal(moved.tasks.find((x) => x.id === finished.id).owner, alice.name);
  assert.deepEqual(moved.meetings.find((x) => x.id === meeting.id).attendees, [boss.name]);
  assert.deepEqual(moved.meetings.find((x) => x.id === external.id).attendees, []);
});

test('a pooled customer is visible only to management, then only to the new seller and management', async (t) => {
  const { db, read, submit } = await team(t);
  const id = company(alice);
  await submit(alice, [{ type: 'release', id, value: '区域调整' }]);
  assert.equal((await read(boss)).data.customers.find((c) => c.id === id).pool.state, 'public');
  for (const seller of [alice, bob]) {
    assert.doesNotMatch(JSON.stringify(await read(seller)), /alice\.example|Alice 私密邮件/);
    await assert.rejects(submit(seller, [{ type: 'assignPool', id, value: bob.name }]), { status: 403 });
  }
  await db.execute(
    "UPDATE crm_record SET payload=json_set(payload,'$.pool.availableAt','2000-01-01T00:00:00Z') WHERE kind='customers'",
  );
  await submit(boss, [{ type: 'assignPool', id, value: bob.name }]);
  assert.match(JSON.stringify(await read(bob)), /Alice 私密邮件/);
  assert.doesNotMatch(JSON.stringify(await read(alice)), /alice\.example|Alice 私密邮件/);
});

test('service returns notification history only to active admins and never reconciles a local copy', async (t) => {
  // Embedded libSQL can hold a Windows file lock until the process exits.
  if (process.argv[2] !== '--verify-service') {
    const dir = mkdtempSync(join(tmpdir(), 'crm-isolation-'));
    t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
    execFileSync(
      process.execPath,
      ['--test-name-pattern=^service returns', fileURLToPath(import.meta.url), '--verify-service', dir],
      { windowsHide: true },
    );
    return;
  }
  const url = pathToFileURL(join(process.argv[3], 'synthetic.db')).href;
  process.env = {
    OUTREACH_DATABASE_URL: url,
    CRM_TEAM_ENABLED: 'true',
    CRM_ADMIN_NAME: boss.name,
    CRM_ADMIN_EMAIL: boss.email,
    CRM_ADMIN_MEMBER_ID: boss.login,
  };
  const db = createClient({ url });
  try {
    await db.executeMultiple(readFileSync(new URL('../db/outreach.sql', import.meta.url), 'utf8'));
    await db.executeMultiple(`
      CREATE TABLE crm_reminder_outbox(ref,kind,state,recipient,updated_ms,due_ms);
      INSERT INTO crm_reminder_outbox VALUES('internal','demo','retry','boss@nexbodyfit.com',1,2);
    `);
  } finally {
    db.close();
  }
  const first = await workspace(boss.login);
  assert.equal(first.outbox[0].recipient, boss.email);
  const saved = await workspace(boss.login, { version: first.version, ops: [member(alice), member(bob)] });
  for (const user of [alice, bob]) {
    const view = await workspace(user.login);
    assert.equal(view.data.emailEnabled, false);
    assert.equal('outbox' in view, false);
    assert.equal(JSON.stringify(view).includes(boss.email), false);
  }
  await workspace(boss.login, { version: saved.version, ops: [member({ ...alice, active: false })] });
  await assert.rejects(workspace(alice.login), { status: 403 });
  assert.deepEqual(await reconcile(true), { enabled: false });
});
