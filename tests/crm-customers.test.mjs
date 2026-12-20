import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const { outputFiles } = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/crm/customer.ts', import.meta.url))],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { conflictMessage, contactList, customerFromForm, eligibleOwners, normalizeDomain, productList } =
  await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

function form() {
  const values = new FormData();
  const fields = {
    name: 'Studio',
    country: 'UAE',
    type: '经销商',
    grade: 'S',
    intent: '低',
    domain: 'https://www.studio.example/path',
    tags: '试用，展会,试用',
    'second.name': 'Lee',
    'second.email': 'manager@studio.example',
    'first.name': 'Noor',
    'first.email': 'tech@studio.example',
    'first.role': '技术评估',
  };
  for (const [field, value] of Object.entries(fields)) values.set(field, value);
  for (const key of ['second', 'first', 'unused']) values.append('contactKey', key);
  for (const name of ['F20', 'X60']) values.append('product', name);
  return values;
}
const today = '2027-01-01';

test('CRM primary contact and default product follow user order, independent from grade and intent', () => {
  const c = customerFromForm(form(), undefined, today, 'Ling');
  assert.equal(c.owner, 'Ling');
  assert.equal(c.contact, 'Lee');
  assert.equal(c.email, 'manager@studio.example');
  assert.equal(c.contacts.length, 2);
  assert.equal(c.contacts[1].role, '技术评估');
  assert.equal(c.product, 'F20');
  assert.deepEqual(productList(c), ['F20', 'X60']);
  assert.equal(c.domain, 'studio.example');
  assert.deepEqual(c.tags, ['试用', '展会']);
  assert.equal(c.grade, 'S');
  assert.equal(c.intent, '低');
});

test('CRM checks secondary contacts and website duplicates, including suppressed companies', () => {
  const c = customerFromForm(form(), undefined, today, 'Ling');
  const old = { id: 'another.example', name: 'Another', email: 'TECH@STUDIO.EXAMPLE', status: '已停联' };
  assert.match(conflictMessage(c, [old]), /停联/);
  assert.match(conflictMessage(c, [{ ...old, email: '', domain: 'www.STUDIO.example' }]), /重复/);
  assert.equal(conflictMessage(c, [c]), '');
  const same = form();
  same.set('first.email', 'MANAGER@studio.example');
  assert.match(conflictMessage(customerFromForm(same, undefined, today, 'Ling'), []), /同一邮箱/);
  assert.equal(normalizeDomain('https://user:password@studio.example'), '');
  assert.equal(normalizeDomain('javascript:alert(1)'), '');
});

test('CRM imported records retain suppression, domain, outreach history and missing creation date', () => {
  const imported = {
    id: 'origin.example',
    domain: 'origin.example',
    created: '',
    email: 'info@origin.example',
    name: 'Studio',
    owner: 'Alex',
    history: [{ kind: '收到回信' }],
    status: '已停联',
    stopReason: '退订',
    product: '未记录',
  };
  assert.equal(contactList(imported)[0].email, imported.email);
  assert.deepEqual(productList(imported), []);
  const c = customerFromForm(form(), imported, today, 'Ling');
  for (const name of ['id', 'domain', 'created', 'owner', 'history', 'status', 'stopReason']) {
    assert.deepEqual(c[name], imported[name]);
  }
});

test('CRM forms limit ownership choices to active members and lock assignment for sales', () => {
  const data = {
    members: [
      { name: 'Ling', active: true },
      { name: 'Alex', active: false },
      { name: 'Mia', active: true },
    ],
  };
  assert.deepEqual(eligibleOwners(data), ['Ling', 'Mia']);
  assert.deepEqual(eligibleOwners({ ...data, user: 'Mia', canManage: false }), ['Mia']);
  assert.deepEqual(eligibleOwners({ ...data, user: 'Mia', canManage: false }, 'Ling'), ['Ling']);
});
