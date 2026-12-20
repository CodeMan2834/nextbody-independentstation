import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const bundle = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/crm/teamReportData.ts', import.meta.url))],
  platform: 'node',
  format: 'esm',
  bundle: true,
  write: false,
});
const { teamReport, rate, average } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);
const report = (customers, deals = [], members = []) =>
  teamReport({ customers, deals, members }, '2026-12-01', '2026-12-20');
const customer = {
  id: '1',
  name: 'Group',
  owner: 'A',
  history: [],
  created: '2026-12-01',
  source: '官网询盘',
  due: '2026-12-19',
};
const deal = {
  id: 'd',
  customerId: '1',
  created: '2026-12-08',
  stage: '商务洽谈',
  value: 100,
  currency: 'USD',
  title: 'X60',
};

test('sales report uses a distinct new-customer cohort, dated closed deals and current open balances', () => {
  const data = [customer, { ...customer, id: '2', owner: 'C', created: '2026-11-01', status: '已停联' }];
  const deals = [
    deal,
    { ...deal, id: 'd2', owner: 'B', value: 0, currency: 'EUR' },
    { ...deal, id: 'd3', customerId: '2', created: '2026-11-01', stage: '已赢单', closeDate: '2026-12-12' },
    { ...deal, id: 'd4', stage: '已失单', closeDate: '2026-11-30', created: '2026-11-30' },
  ];
  const { team, rows } = report(data, deals, [{ name: 'D', active: true, role: 'sales' }]);
  assert.equal(team.created.length, 1);
  assert.equal(team.newDeals.length, 2);
  assert.equal(team.converted.length, 1);
  assert.equal(rate(team.converted.length, team.created.length), '100%');
  assert.equal(team.won.length, 1);
  assert.equal(team.lost.length, 0);
  assert.equal(team.overdue.length, 1);
  assert.deepEqual(
    team.pipeline.map((r) => [r.deal.currency, r.deal.value]),
    [
      ['USD', 100],
      ['EUR', 0],
    ],
  );
  assert.equal(rows.find((r) => r.name === 'B').newDeals.length, 1);
  assert.equal(rows.find((r) => r.name === 'A').pipeline.length, 2);
  assert.equal(rows.find((r) => r.name === 'D').created.length, 0);
  assert.equal(rate(0, 0), '—');
});
test('qualifications exclude raw mail, deduplicate within period and use Beijing calendar boundaries', () => {
  const history = [
    { kind: '有效沟通', at: '2026-11-30T15:59:59Z', text: 'last month' },
    { kind: '有效沟通', at: '2026-11-30T16:00:00Z', text: 'first' },
    { kind: '有效沟通', at: '2026-12-01T04:00:00Z', text: 'second' },
  ];
  const { team } = report(
    [
      { ...customer, history },
      { ...customer, id: '2', history: [{ kind: '收到回信', at: '2026-12-12T00:00Z', text: 'unknown' }] },
      { ...customer, id: '3', history: [{ kind: '有效沟通', at: '2026-12-20T16:00:00Z', text: 'future' }] },
    ],
    [{ ...deal, qualification: '有效回复' }],
  );
  assert.deepEqual(
    team.qualified.map((r) => r.note),
    ['first'],
  );
  assert.equal(report([customer], [{ ...deal, qualification: '有效回复' }]).team.qualified.length, 1);
});
test('recycle and redistribution are attributed separately with one reactivation per assignment', () => {
  const history = [
    { kind: '转入公海', at: '2026-12-02T00:00Z', text: 'A · 未回复' },
    { kind: '公海分配', at: '2026-12-04T00:00Z', text: 'B · 原负责人 A' },
    { kind: '转入公海', at: '2026-12-06T00:00Z', text: 'B · 未回复' },
    { kind: '公海分配', at: '2026-12-08T00:00Z', text: 'C · 原负责人 B' },
    { kind: '有效沟通', at: '2026-12-09T00:00Z', text: '首次确认' },
    { kind: '有效沟通', at: '2026-12-10T00:00Z', text: '后续确认' },
  ];
  const c = {
    ...customer,
    owner: 'C',
    history,
    pool: { state: 'assigned', priorOwner: 'B', releasedAt: history[2].at, assignedAt: history[3].at },
  };
  const { team } = report([c]);
  assert.equal(team.created[0].owner, 'A');
  assert.equal(team.returned.length, 2);
  assert.equal(team.assigned.length, 2);
  assert.deepEqual(
    team.revived.map((r) => r.owner),
    ['C'],
  );
  assert.equal(team.qualified[0].owner, 'C');
  assert.equal(team.overdue[0].owner, 'C');
  const unassigned = {
    ...customer,
    owner: '',
    pool: { state: 'public', priorOwner: 'A', releasedAt: history[0].at, reason: '未回复' },
  };
  const pool = report([unassigned]);
  assert.equal(pool.team.returned[0].owner, 'A');
  assert.equal(pool.team.overdue.length, 0);
});
test('first reply time requires a timestamped customer reply followed by an outbound without linked bounce', () => {
  const mailEvents = [
    { id: '0', kind: 'sent', at: '2026-12-08T00:00Z' },
    { id: '1', kind: 'auto', at: '2026-12-09T00:00Z' },
    { id: '2', kind: 'reply', at: '2026-12-10T00:00Z' },
    { id: '3', kind: 'sent', at: '2026-12-10T00:02Z' },
    { id: '4', kind: 'bounce', originalId: '3', at: '2026-12-10T00:04Z' },
    { id: '5', kind: 'sent', at: '2026-12-10T00:30Z', owner: 'B' },
  ];
  const { team } = report([
    { ...customer, mailEvents: [...mailEvents].reverse() },
    { ...customer, id: '2', mailEvents: mailEvents.slice(0, 5) },
  ]);
  assert.equal(team.qualified.length, 0);
  assert.equal(team.response.length, 1);
  assert.equal(team.response[0].owner, 'B');
  assert.equal(average(team.response), '30 分钟');
  assert.equal(average([]), '—');
});

test('direct handoffs preserve the original owner, attribute later contact and never count as pool activity', () => {
  const c = {
    ...customer,
    initialOwner: 'A',
    owner: 'C',
    transfers: [
      { at: '2026-12-09T00:00Z', owner: 'C' },
      { at: '2026-12-03T00:00Z', owner: 'B' },
    ],
    history: [{ kind: '有效沟通', at: '2026-12-05T00:00Z', text: 'confirmed' }],
  };
  const { team } = report([c], [deal]);
  assert.equal(team.created[0].owner, 'A');
  assert.equal(team.qualified[0].owner, 'B');
  assert.equal(team.newDeals[0].owner, 'B');
  assert.equal(team.pipeline[0].owner, 'C');
  assert.equal(team.assigned.length + team.returned.length + team.revived.length, 0);
});
