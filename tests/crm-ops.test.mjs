import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildSync } from 'esbuild';
import { createClient } from '@libsql/client';
import { initialize, load, scope, save } from '../src/lib/crm/workspace.mjs';
import { formalSource } from '../src/lib/crm/admission.mjs';

const { outputFiles } = buildSync({
  stdin: {
    contents:
      "export * from './src/crm/model';export * from './src/crm/customer';export * from './src/crm/source'",
    resolveDir: process.cwd(),
  },
  format: 'esm',
  platform: 'node',
  bundle: true,
  write: false,
});
const { profileOperation, eligibleOwners, snapshot } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
);
const adapt = formalSource(snapshot);
const admin = {
  login: '101',
  name: 'Lead',
  email: 'lead@nexbodyfit.com',
  role: 'admin',
  active: true,
  notify: false,
};
const sales = { ...admin, login: '102', name: 'Sales', role: 'sales', email: 'sales@nexbodyfit.com' };
const ops = {
  ...admin,
  login: '103',
  name: 'Ops',
  role: 'operations',
  email: 'ops@nexbodyfit.com',
  notify: true,
};
const profile = (name = 'Acme') => ({
  id: randomUUID(),
  name,
  country: 'UAE',
  zone: 'Asia/Dubai',
  source: '展会',
  type: '代理商',
  owner: 'Sales',
  contact: 'Ali',
  email: 'ali@' + name.toLowerCase() + '.example',
  phone: '',
  product: 'F20',
});
const privateCustomer = () => ({
  ...profile(),
  status: '待我方回复',
  summary: 'SECRET-summary',
  created: '2026-01-01',
  grade: 'A',
  requirements: 'SECRET-order',
  tags: ['SECRET-tag'],
  next: 'SECRET-task',
  due: '2026-02-03',
  intent: '高',
  approvedEmails: ['ali@acme.example'],
});
const memberOp = (value) => ({ type: 'members', id: value.login, value });
const customerOp = (value) => ({
  type: 'customers',
  id: value.id,
  value,
  entries: [{ kind: '电话', text: 'SECRET-log', at: '' }],
});
async function setup(t) {
  const db = createClient({ url: ':memory:' });
  t.after(() => db.close());
  await db.executeMultiple(readFileSync(new URL('../db/outreach.sql', import.meta.url), 'utf8'));
  await initialize(db, admin);
  const read = async (actor) => scope(await load(db, adapt), actor.login);
  const change = async (actor, ...ops) =>
    save(db, actor.login, { version: (await read(actor)).version, ops }, adapt);
  await change(admin, memberOp(sales), memberOp(ops));
  return { db, read, change };
}

test('Operations receives only profile fields and eligible owner names', async (t) => {
  const { change, read, db } = await setup(t);
  const c = privateCustomer();
  await change(
    admin,
    customerOp(c),
    customerOp({ ...privateCustomer(), ...profile('Blocked'), approvedEmails: [], status: '已停联' }),
  );
  const original = await load(db, adapt);
  original.data.customers.find((x) => x.id === c.id).contacts = [
    { name: 'Ali', email: c.email, privateNotes: 'SECRET-contact' },
  ];
  original.data.customers.push({ ...profile('Pool'), pool: { state: 'public', reason: 'SECRET-reason' } });
  original.data.tasks.push({ id: '1', customerId: c.id, title: 'SECRET-task', owner: 'Ops', done: false });
  original.data.meetings.push({
    id: '2',
    customerId: c.id,
    title: 'SECRET-meeting',
    owner: 'Ops',
    status: '已确认',
  });
  original.data.deals.push({ id: '3', customerId: c.id, title: 'SECRET-deal', value: 123456 });
  const visible = scope(original, ops.login);
  assert.equal(visible.data.operationsOnly, true);
  assert.equal(visible.data.canManage, false);
  assert.deepEqual(
    visible.data.customers.map((x) => x.name),
    ['Acme'],
  );
  assert.deepEqual(visible.data.customers[0].contacts, [{ name: 'Ali', email: c.email }]);
  assert.deepEqual(eligibleOwners(visible.data), ['Lead', 'Sales']);
  assert.deepEqual(eligibleOwners((await read(admin)).data), ['Lead', 'Sales']);
  assert.equal((await read(admin)).data.members.find((m) => m.name === 'Ops').notify, false);
  assert.deepEqual(visible.collab, []);
  assert.doesNotMatch(
    JSON.stringify(visible),
    /SECRET|123456|nexbodyfit.com|approvedEmails|intent|grade|members|mailEvents|rules/,
  );
});

test('Operations batch create, stale edits, profile changes and protected progress', async (t) => {
  const { change, read, db } = await setup(t);
  const c = privateCustomer();
  await change(admin, customerOp(c));
  const stale = await read(ops);
  await change(ops, profileOperation(profile('Delta')), profileOperation(profile('Omega')));
  const created = (await read(sales)).data.customers;
  assert.equal(created.length, 3);
  assert.equal(created.find((x) => x.name === 'Delta').status, '待首次联系');
  const edit = profileOperation({ ...stale.data.customers[0], city: 'Dubai', name: 'Updated' });
  await assert.rejects(save(db, ops.login, { version: stale.version, ops: [edit] }, adapt), /已变化/);
  await change(ops, edit);
  const updated = (await read(sales)).data.customers.find((x) => x.id === c.id);
  assert.equal(updated.city, 'Dubai');
  assert.equal(updated.name, 'Updated');
  for (const field of [
    'owner',
    'created',
    'summary',
    'next',
    'due',
    'status',
    'grade',
    'intent',
    'requirements',
    'tags',
    'approvedEmails',
  ])
    assert.deepEqual(updated[field], c[field]);
  assert.match(updated.history[0].text, /Ops/);
  assert.match(updated.history[1].text, /SECRET-log/);
  await assert.rejects(change(ops, profileOperation({ ...c, email: 'changed@acme.example' })), /已核实/);
  await assert.rejects(change(ops, profileOperation(profile('Delta'))), /已建档/);
});

test('Operations rejects direct or mixed submissions outside the profile contract', async (t) => {
  const { change, read } = await setup(t);
  const c = privateCustomer();
  await change(admin, customerOp(c));
  const edit = profileOperation(c);
  for (const type of [
    'customers',
    'members',
    'deals',
    'tasks',
    'meetings',
    'notify',
    'complete',
    'release',
    'assignPool',
    'rules',
  ])
    await assert.rejects(change(ops, { ...edit, type }), (e) => e.status === 403);
  for (const malicious of [
    { status: '已停联' },
    { summary: 'text' },
    { approvedEmails: [] },
    { history: [] },
    { grade: 'S' },
    { stopReason: 'test' },
  ])
    await assert.rejects(change(ops, { ...edit, value: { ...edit.value, ...malicious } }), /基础字段/);
  await assert.rejects(change(ops, { ...edit, entries: [] }), /运营/);
  await assert.rejects(change(ops, { ...edit, link: 'acme.example' }), /运营/);
  await assert.rejects(change(ops, { ...edit, fromReview: true }), /运营/);
  await assert.rejects(
    change(ops, profileOperation(profile('Delta')), profileOperation({ ...c, owner: 'Lead' })),
    /负责人/,
  );
  assert.equal((await read(admin)).data.customers.length, 1);
  await assert.rejects(change(sales, edit), /运营/);
  await assert.rejects(change(ops, profileOperation({ ...profile('Delta'), owner: 'Ops' })), /负责人/);
  await assert.rejects(change(admin, customerOp({ ...c, owner: 'Ops' })), /负责人/);
  await assert.rejects(change(admin, memberOp({ ...sales, role: 'operations' })), /转交/);
});
