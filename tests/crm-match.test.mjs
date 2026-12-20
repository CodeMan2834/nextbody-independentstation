import test from 'node:test';
import assert from 'node:assert/strict';
import { matchUnassigned } from '../src/lib/crm/match.mjs';

function setup() {
  const a = {
    id: 'gym.example',
    name: 'Gym',
    domain: 'gym.example',
    email: 'team@gym.example',
    contacts: [{ email: 'team@gym.example' }, { email: 'Owner@Gym.example' }],
    history: [],
    status: '等客户回复',
  };
  const b = {
    id: 'crm-uuid',
    name: 'Store',
    domain: 'store.example',
    email: 'buyer@store.example',
    history: [],
    status: '待首次联系',
  };
  const data = { customers: [a, b], deals: [{ id: 'deal' }] };
  const approved = new Map([
    ['Owner@Gym.Example', a.id],
    [b.email, b.id],
  ]);
  const msg = {
    id: '<1>',
    peer: 'owner@gym.EXAMPLE',
    domain: null,
    suggested: 'gym.example',
    kind: '收到回信',
    at: '2027-03-05T04:00:00.000Z',
    subject: 'X60',
    excerpt: 'Could we talk?',
  };
  return { a, b, data, approved, msg };
}

test('only approved exact primary and supplemental peers are projected into the correct CRM account', () => {
  const { data, approved, msg, b } = setup();
  const rows = [msg, { ...msg, id: '<2>', peer: b.email, suggested: null, kind: '历史回信' }];
  const before = structuredClone({ data, rows, approved });
  const matched = matchUnassigned(data, rows, approved);
  assert.deepEqual({ data, rows, approved }, before);
  assert.notEqual(matched, data);
  assert.equal(matched.deals, data.deals);
  assert.deepEqual(matched.customers[0].history, [
    { at: msg.at, kind: '收到回信', text: '收到回信 · X60 Could we talk?' },
  ]);
  assert.equal(matched.customers[1].history[0].kind, '历史回信');
  assert.ok(matched.customers.every((c) => c.status === '待我方回复' && c.history.length === 1));
  assert.deepEqual(matchUnassigned(matched, rows, approved), matched);
});

test('the peer must have a current, unique and independently approved company link', () => {
  const { a, b, data, msg, approved } = setup();
  assert.deepEqual(matchUnassigned(data, [msg]), data);
  assert.deepEqual(matchUnassigned(data, [msg], new Map([[msg.peer, b.id]])), data);
  assert.deepEqual(matchUnassigned(data, [msg], new Map([...approved, [msg.peer, b.id]])), data);
  a.contacts.pop();
  assert.deepEqual(matchUnassigned(data, [msg], approved), data);
  a.contacts.push({ email: msg.peer });
  b.contacts = [{ email: msg.peer }];
  assert.deepEqual(matchUnassigned(data, [msg], approved), data);
});

test('unrelated suggestions, internal addresses, mixed recipients and system notices never leak into CRM', () => {
  const { a, data, approved, msg } = setup();
  a.contacts.push({ email: 'sales@nexbodyfit.com' });
  approved.set('sales@nexbodyfit.com', a.id);
  const blocked = [
    { suggested: 'store.example' },
    { suggested: 'other.example' },
    { peer: 'other@gym.example' },
    { peer: 'owner+tag@gym.example' },
    { peer: 'owner@gym.example,other@gym.example' },
    { peer: 'sales@nexbodyfit.com', suggested: null },
    { at: 'invalid' },
    { domain: 'gym.example' },
    { kind: '销售已回信', reason: '核对外发收件人' },
    { reason: '联系人与邮件线程指向不同企业' },
    ...['内部转交', '工单通知', '退信通知', '退订', '硬退信', '自动回复', '已读回执'].map((kind) => ({
      kind,
    })),
  ].map((change, i) => ({ ...msg, id: 'reject-' + i, ...change }));
  assert.deepEqual(matchUnassigned(data, blocked, approved), data);
});

test('conflicting rows with the same message id are skipped and identical rows are deduplicated', () => {
  const { data, msg, approved, b } = setup();
  assert.deepEqual(matchUnassigned(data, [msg, { ...msg, peer: b.email, suggested: null }], approved), data);
  const copy = { ...msg, id: '<duplicate>', at: '2027-03-05T12:00:00+08:00' };
  const matched = matchUnassigned(data, [msg, { ...msg }, copy], approved);
  assert.equal(matched.customers[0].history.length, 1);
});

test('newer personal follow-up and stopped states take precedence over imported history', () => {
  const { a, data, msg, approved } = setup();
  a.history.push({ at: '2027-03-06T09:00:00Z', kind: '电话', text: '已联系' });
  a.status = '已跟进';
  const matched = matchUnassigned(data, [msg], approved).customers[0];
  assert.equal(matched.status, '已跟进');
  assert.deepEqual(
    matched.history.map((e) => e.kind),
    ['电话', '收到回信'],
  );
  a.status = '已停联';
  assert.deepEqual(matchUnassigned(data, [msg], approved), data);
});

test('a confirmed single-recipient reply closes the pending alert until the next inbound', () => {
  const { data, msg, approved } = setup();
  const sales = {
    ...msg,
    id: '<2>',
    kind: '销售已回信',
    reason: '单一外发收件人',
    at: '2027-03-06T05:00:00Z',
  };
  const sent = matchUnassigned(data, [sales, msg], approved);
  assert.equal(sent.customers[0].status, '等客户回复');
  const newer = { ...msg, id: '<3>', at: '2027-03-07T14:00:00Z' };
  const next = matchUnassigned(sent, [sales, newer, msg], approved).customers[0];
  assert.equal(next.status, '待我方回复');
  assert.deepEqual(
    next.history.map((e) => e.kind),
    ['收到回信', '销售已回信', '收到回信'],
  );
});
