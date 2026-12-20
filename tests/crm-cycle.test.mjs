import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, evaluateCycle, cooldownUntil } from '../src/lib/crm/cycle.mjs';

const at = (day) => '2026-' + day + 'T08:00:00Z';
const send = (id) => ({ id, kind: 'sent', at: at(id) });
const five = ['11-02', '11-05', '11-10', '11-13', '11-18'].map(send);
const base = { id: 'abc', owner: 'A', country: '阿联酋', mailEvents: five };
const cycle = (overrides = {}, data = {}, now = at('12-20'), rules = defaults) =>
  evaluateCycle({ ...base, ...overrides }, data, rules, Date.parse(now));

test('first verified send starts a cycle; four warns and five waits for 5+3 local business days', () => {
  assert.equal(cycle({ mailEvents: [] }).stage, 'normal');
  const one = cycle({ mailEvents: five.slice(0, 1) });
  assert.equal(one.count, 1);
  assert.equal(one.nextOn, '2026-11-05');
  assert.equal(cycle({ mailEvents: five.slice(0, 4) }).stage, 'warn');
  const waiting = cycle({}, {}, '2026-11-24T19:59:59Z');
  assert.equal(waiting.stage, 'wait');
  assert.equal(waiting.reviewOn, '2026-11-25');
  assert.equal(waiting.autoOn, '2026-11-30');
  assert.equal(cycle({}, {}, '2026-11-24T20:00:00Z').stage, 'review');
  assert.equal(cycle({}, {}, '2026-11-29T19:59:59Z').stage, 'review');
  assert.equal(cycle({}, {}, '2026-11-29T20:00:00Z').stage, 'auto');
  assert.equal(cycle({}, {}, at('11-30'), { ...defaults, wait: 7 }).stage, 'review');
});

test('overlapping sync results cannot inflate the count; early reminders restart the interval and wait', () => {
  const dupes = [five[3], five[1], ...five.toReversed()];
  const c = cycle({ mailEvents: dupes });
  assert.equal(c.count, 5);
  assert.equal(c.total, 5);
  assert.equal(c.firstSent, '2026-11-02T08:00:00.000Z');
  assert.equal(c.lastSent, '2026-11-18T08:00:00.000Z');
  const close = cycle({ mailEvents: [...dupes, send('11-04')] });
  assert.equal(close.total, 6);
  assert.equal(close.count, 4);
  const later = cycle({ mailEvents: [...dupes, send('11-19')] });
  assert.equal(later.count, 5);
  assert.equal(later.reviewOn, '2026-11-26');
  assert.equal(cycle({ mailEvents: undefined, history: five.map((m) => ({ ...m, kind: '邮件' })) }).count, 0);
});

test('recipient weekends, dates across time zones, holidays and market aliases', () => {
  for (const country of ['阿联酋', 'U.A.E.', 'AE', 'United Arab Emirates']) {
    const c = cycle({ country, mailEvents: [send('12-01')] });
    assert.equal(c.nextOn, '2026-12-08');
  }
  for (const country of ['沙特阿拉伯', 'KSA', 'Saudi Arabia']) {
    // From Wednesday, Thursday/Sunday/Monday are the next 3 business days.
    assert.equal(cycle({ country, mailEvents: [send('11-04')] }).nextOn, '2026-11-09');
  }
  const single = { ...five[0], at: '2026-11-02T20:00:00Z' };
  assert.equal(cycle({ country: 'SG', mailEvents: [single] }).nextOn, '2026-11-06');
  assert.equal(cycle({ country: '俄罗斯', mailEvents: [single] }).stage, 'unknown');
  assert.equal(cycle({ country: '俄罗斯', zone: 'Europe/Moscow', mailEvents: [single] }).stage, 'normal');
});

test('automatic receipts do not qualify as customer replies, unlike recorded contacts', () => {
  const receipt = { id: 'r1', kind: 'auto', at: at('11-23') };
  assert.equal(
    cycle({ mailEvents: [...five, receipt], history: [{ kind: '工单回执', at: receipt.at }] }).stage,
    'auto',
  );
  const human = cycle({
    mailEvents: [...five, { ...receipt, kind: 'reply' }],
    history: [{ kind: '收到回信', at: receipt.at }],
  });
  assert.equal(human.replyCount, 1);
  assert.equal(human.lastReply, '2026-11-23T08:00:00.000Z');
  assert.equal(human.stage, 'protected');
  for (const kind of ['电话', '即时通讯', '现场沟通', '有效沟通', '历史回信', '客户回复'])
    assert.equal(cycle({ history: [{ kind, at: receipt.at }] }).stage, 'protected');
});

test('opt outs, active deals, open tasks and meetings override elapsed time', () => {
  for (const field of [
    { status: '已停联' },
    { status: '待我方回复' },
    { stopReason: '拒收' },
    { pool: { state: 'public' } },
  ])
    assert.equal(cycle(field).stage, 'protected');
  for (const field of [
    { deals: [{ customerId: 'abc', stage: '商务洽谈' }] },
    { meetings: [{ customerId: 'abc', status: '已确认' }] },
    { tasks: [{ customerId: 'abc', done: false }] },
  ])
    assert.equal(cycle({}, field).stage, 'protected');
  assert.equal(
    cycle(
      {},
      {
        deals: [
          { customerId: 'another', stage: '需求确认' },
          { customerId: 'abc', stage: '已失单' },
        ],
      },
    ).stage,
    'auto',
  );
});

test('ambiguous evidence, missing calendar, incomplete sync and unresolved bounces cannot trigger auto transfer', () => {
  for (const country of ['unknown', 'UAE / Saudi Arabia', ''])
    assert.equal(cycle({ country }).stage, 'unknown');
  for (const e of [
    { ...five[0], at: at('11-06') },
    { ...five[0], id: '' },
    send('12-31'),
    send('02-31'),
    { ...five[0], at: '2026-11-02' },
    { id: 'hard', kind: 'bounce', at: at('11-19') },
  ])
    assert.equal(cycle({ mailEvents: [...five, e] }).stage, 'unknown');
  assert.equal(cycle({}, {}, '2031-02-02T00:00:00Z').stage, 'unknown');
  assert.equal(cycle({}, { partial: true }).stage, 'unknown');
  assert.equal(cycle({ mailHold: '待核实' }).stage, 'unknown');
  const bounced = cycle({
    mailEvents: [...five, { id: 'bounce', kind: 'bounce', at: at('11-19'), originalId: five[4].id }],
  });
  assert.equal(bounced.count, 4);
  assert.equal(bounced.stage, 'warn');
});

test('reassignment preserves historical totals but starts a fresh cycle after the assignment instant', () => {
  const pool = { state: 'assigned', assignedAt: at('11-25') };
  const c = cycle({
    pool,
    mailEvents: [...five, { id: 'reply', kind: 'reply', at: at('11-19') }, send('11-25'), send('12-01')],
  });
  assert.equal(c.total, 7);
  assert.equal(c.replyCount, 1);
  assert.equal(c.count, 1);
  assert.equal(c.stage, 'normal');
  assert.equal(cycle({ pool: { state: 'assigned' } }).stage, 'unknown');
  assert.equal(cooldownUntil('GB', '2026-12-01T12:00:00+04:00'), '2026-12-31T08:00:00.000Z');
  assert.equal(cooldownUntil('AE', at('12-01'), 3), '2026-12-04T08:00:00.000Z');
  assert.equal(cooldownUntil('AE', 'not a timestamp', 3), '');
});
