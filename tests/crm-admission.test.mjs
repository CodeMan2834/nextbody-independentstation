import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { buildSync } from 'esbuild';
import { initialize, load, save, scope } from '../src/lib/crm/workspace.mjs';
import { formalSource } from '../src/lib/crm/admission.mjs';
import { review } from '../src/lib/crm/review.mjs';
import { insertRow, freshProgress, statement as sql } from '../src/lib/outreach/store.mjs';
const bundle = buildSync({
  entryPoints: ['src/crm/source.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
});
const { snapshot } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);
const formal = formalSource(snapshot);
const admin = {
  name: 'Supervisor',
  login: '101',
  role: 'admin',
  active: true,
  email: 'supervisor@nexbodyfit.com',
  notify: false,
};
const check = async () => {};
const domain = 'store.example';
const raw = {
  domain,
  company: 'Store',
  country: 'UAE',
  business_email: 'contact@store.example',
  product: 'F20',
  added: '2026-01-03',
  subject: 'hello',
  body: 'draft',
};
const convert = { domain, owner: 'Supervisor', action: 'convert' };
const message = (kind = '收到回信', d = domain, at = '2026-01-04T01:02:03Z') =>
  sql('INSERT INTO outreach_received VALUES (?,?,?,?,?,?)', randomUUID(), d, at, kind, 'Test', 'An excerpt');
async function setup(t, owner = '', state = 'queued') {
  const db = createClient({ url: ':memory:' });
  t.after(() => db.close());
  await db.executeMultiple(readFileSync('db/outreach.sql', 'utf8'));
  await db.execute(insertRow(raw, { ...freshProgress, owner }, state, '2026-01-01'));
  await initialize(db, admin, formal);
  const read = async (login = '101') => scope(await load(db, formal), login);
  const leads = (body, login = '101') => review(db, login, formal, body, check);
  const write = async (ops, login = '101') =>
    save(db, login, { version: (await read(login)).version, ops }, formal);
  return { db, read, leads, write };
}
function manual(name = 'Studio', d = 'studio.example') {
  const id = randomUUID();
  const value = {
    id,
    domain: d,
    name,
    country: 'UAE',
    type: 'Gym',
    owner: admin.name,
    zone: '',
    source: '其他',
    contact: '',
    phone: '',
    email: '',
    product: 'X60',
    created: '2026-03-10',
    status: '待首次联系',
    next: '',
    due: '',
    summary: '',
  };
  return { id, type: 'customers', value };
}
test('Team starts empty, legacy preview stays intact. Machine replies never create customers', async (t) => {
  const { db, read, leads } = await setup(t);
  await db.batch([
    message('自动回复'),
    message('已读回执'),
    message('退信通知'),
    message('工单通知'),
    message('销售已回信'),
    message('收到回信', null),
  ]);
  assert.equal((await load(db, snapshot)).data.customers.length, 1);
  assert.equal((await read()).data.customers.length, 0);
  assert.deepEqual(await leads(), { items: [], unmatched: 1 });
  assert.doesNotMatch(JSON.stringify(await read()), /store\.example|An excerpt/);
  await assert.rejects(leads(convert), /已处理/);
  await db.execute(message());
  assert.equal((await leads()).items[0].replyCount, 1);
  assert.equal((await read()).data.customers.length, 0);
  await leads({ action: 'dismiss', domain });
  assert.ok((await leads()).items[0].dismissed);
  await assert.rejects(leads(convert), /核实/);
  await leads({ action: 'restore', domain });
  assert.equal((await leads()).items[0].dismissed, false);
  await leads({ action: 'dismiss', domain });
  await db.execute(message('收到回信', domain, '2099-01-01T00:00:00Z'));
  assert.equal((await leads()).items[0].dismissed, false);
});
test('Confirmed conversion joins live history once, cancels queued mail and prevents resubmission', async (t) => {
  const { db, read, leads } = await setup(t);
  await db.execute(message());
  await leads(convert);
  const data = (await read()).data;
  assert.equal(data.customers.length, 1);
  assert.equal(data.customers[0].owner, admin.name);
  assert.equal(data.customers[0].id, domain);
  assert.equal(data.customers[0].history.filter((h) => h.kind === '收到回信').length, 1);
  assert.equal(data.deals.length, 0);
  assert.equal((await leads()).items.length, 0);
  await assert.rejects(leads(convert), /已处理/);
  await db.execute(message('销售已回信', domain, '2026-01-06T00:00:00Z'));
  assert.equal((await read()).data.customers[0].status, '等客户回复');
  assert.equal((await db.execute('select mail_state from outreach_companies')).rows[0].mail_state, 'draft');
  for (const next of ['queued', 'sending'])
    assert.equal((await db.execute(sql('UPDATE outreach_companies SET mail_state=?', next))).rowsAffected, 0);
  assert.equal((await db.execute('SELECT * FROM outreach_received')).rows.length, 2);
});
test('An assigned record needs a supervisor, login, owner and clean contact status', async (t) => {
  const { db, read, leads, write } = await setup(t, admin.name);
  assert.ok((await leads()).items[0].assignedOnly);
  await write([
    {
      type: 'members',
      id: '102',
      value: {
        ...admin,
        login: '102',
        name: 'Sales',
        email: 'sales@nexbodyfit.com',
        role: 'sales',
      },
    },
  ]);
  await assert.rejects(leads(undefined, '102'), /主管/);
  await assert.rejects(leads(convert, '102'), /主管/);
  await assert.rejects(leads({ ...convert, owner: '' }), /负责/);
  await assert.rejects(
    review(db, '101', formal, convert, async () => {
      throw Error('revoked');
    }),
    /revoked/,
  );
  await db.execute('UPDATE outreach_companies SET blocked=1');
  assert.ok((await leads()).items[0].blocked);
  await assert.rejects(leads(convert), /核实/);
  const hit = manual('Other', 'www.store.example');
  await assert.rejects(write([hit]), /停联/);
  assert.equal((await read()).data.customers.length, 0);
});
test('Manual bulk entry rolls back conflicts and links history only after supervisor confirmation', async (t) => {
  const { db, read, leads, write } = await setup(t);
  const independent = manual(),
    op = manual('Store UAE', 'https://www.store.example/');
  assert.equal((await leads()).items.length, 0);
  await assert.rejects(write([independent, op]), (e) => e.confirmations?.[0].domain === domain);
  assert.equal((await read()).data.customers.length, 0);
  const emailMatch = manual('Another', 'different.example');
  emailMatch.value.email = 'Contact@store.example';
  await assert.rejects(write([emailMatch]), /Confirm outreach/);
  await assert.rejects(write([manual('STORE', 'another.example')]), /Confirm outreach/);
  await write([
    independent,
    {
      ...op,
      id: domain,
      link: domain,
      value: { ...op.value, id: domain, domain },
    },
  ]);
  assert.equal((await read()).data.customers.length, 2);
  assert.equal(
    (
      await db.execute(
        insertRow(
          {
            ...raw,
            domain: 'studio.example',
            company: 'Separate',
            business_email: 'hi@studio.example',
          },
          freshProgress,
          'queued',
          '2026-03-11',
        ),
      )
    ).rowsAffected,
    0,
  );
  await assert.rejects(write([manual()]), /已建档/);
  await assert.rejects(write([op]), /已在 CRM/);
});
