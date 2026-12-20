import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

// Bundle only pure data modules in memory. No Next server, mailbox or database involved.
const bundle = buildSync({
  stdin: {
    resolveDir: fileURLToPath(new URL('../src/crm/', import.meta.url)),
    contents: "export * from './model'; export * from './source'; export * from './seed';",
  },
  platform: 'node',
  format: 'esm',
  bundle: true,
  write: false,
});
const { snapshot, seed, dayKey, shift, clock, stages } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);

test('CRM live snapshot keeps sync metadata, normalizes dates and never invents deals', () => {
  const body = {
    lastSync: '2027-01-04T02:30:00Z',
    partial: true,
    items: [
      {
        company: 'Example Studio',
        domain: 'studio.example',
        business_email: 'team@studio.example',
        added: '2026-12-31T16:01:00Z',
        reviewed_on: '2026-12-30',
        owner: 'Example Rep',
        stage: '有意向',
        conversation: '待我方回复',
        product: 'X60',
        note: '准备报价',
        action: '回复交付时间',
        due: '2027-01-05',
        meeting: { when: '2027-01-05T09:30:00+04:00', mode: '视频', zone: 'Asia/Dubai', status: '已确认' },
        log: [
          { at: '2027-01-03T09:00:00+08:00', summary: '已寄资料' },
          { at: 'invalid', summary: '无效时间' },
          { at: '2027-01-03T04:00:00Z', kind: '客户回复', summary: '询问交付时间' },
        ],
      },
    ],
  };
  const original = structuredClone(body);
  const { data, sync, partial } = snapshot(body);
  assert.deepEqual(body, original);
  assert.equal(sync, original.lastSync);
  assert.equal(partial, true);
  assert.deepEqual(data.deals, []);
  assert.equal(data.customers.length, 1);
  const [c] = data.customers;
  assert.equal(c.id, 'studio.example');
  assert.equal(c.email, 'team@studio.example');
  assert.equal(c.source, '拓客库');
  assert.equal(c.created, '2027-01-01');
  assert.equal(c.status, '待我方回复');
  assert.equal(c.next, '回复交付时间');
  assert.equal(c.due, '2027-01-05');
  assert.deepEqual(
    c.history.map((h) => h.text),
    ['询问交付时间', '已寄资料'],
  );
  assert.equal(data.meetings.length, 1);
  const [m] = data.meetings;
  assert.equal(m.customerId, c.id);
  assert.equal(m.start, '2027-01-05T05:30:00.000Z');
  assert.equal(clock(m.start, c.zone), '09:30');
  assert.equal(clock(m.start), '13:30');
  c.history[0].text = 'local edit';
  assert.deepEqual(body, original);
});

test('outbound holds and bounces are not manual first touches or confirmed interest', () => {
  const row = { domain: 'preview.example', company: 'Trial', conversation: '尚未发信' };
  const sent = {
    ...row,
    conversation: '首封已发 · 等客户',
    submitted_at: '2026-12-01',
    log: [{ kind: '退信通知', at: '2026-12-03', summary: 'delivery' }],
  };
  const { data } = snapshot({
    items: [
      { ...row, mail_state: 'queued', product: 'X60', trialInferredProduct: true },
      { ...row, mail_state: 'uncertain' },
      { ...row, mail_state: 'sending' },
      { ...row, stage: '暂缓' },
      sent,
      { ...sent, lastPersonalAt: '2026-12-05' },
      { ...sent, conversation: '待我方回复' },
      { ...sent, blocked: 1 },
    ],
  });
  assert.deepEqual(
    data.customers.map((c) => c.status),
    ['首封排队中', '待核实', '发送中', '暂缓', '退信待核实', '等客户回复', '待我方回复', '已停联'],
  );
  assert.match(data.customers[0].summary, /意向未确认/);
  assert.equal(data.customers[0].promotedProduct, 'X60');
  assert.equal(data.customers[0].product, '未记录');
  assert.equal(data.deals.length, 0);
});

test('CRM live snapshot prioritizes stop-contact and skips malformed meetings', () => {
  const meeting = { when: '2027-01-01T10:00Z', mode: '视频', zone: 'Bad/Zone', status: '已确认' };
  const { data } = snapshot({
    items: [
      { domain: 'a.example', company: 'A', blocked: 1, conversation: '等客户回复', meeting },
      {
        domain: 'b.example',
        company: 'B',
        conversation: '尚未发信',
        meeting: { ...meeting, when: 'invalid' },
      },
      {
        domain: 'c.example',
        company: 'C',
        conversation: '等客户确认',
        meeting: { ...meeting, status: 'unknown' },
      },
      { domain: 'd.example', company: 'D', reviewed_on: '2026-12-31' },
    ],
  });
  assert.deepEqual(
    data.customers.map((c) => c.status),
    ['已停联', '待首次联系', '等客户回复', '待核实'],
  );
  assert.equal(data.customers[0].zone, '');
  assert.equal(data.customers[3].created, '2026-12-31');
  assert.deepEqual(
    data.meetings.map((m) => m.customerId),
    ['a.example'],
  );
  assert.deepEqual(snapshot({ items: [] }).data, { customers: [], meetings: [], deals: [] });
  assert.throws(() => snapshot({ items: {} }), /拓客库格式/);
});

test('CRM calendar rolls over at Beijing midnight and handles leap years', () => {
  assert.equal(dayKey(new Date('2026-12-31T15:59:59Z')), '2026-12-31');
  assert.equal(dayKey(new Date('2026-12-31T16:00:00Z')), '2027-01-01');
  assert.equal(shift('2028-03-01', -1), '2028-02-29');
  assert.equal(shift('2027-03-01', -1), '2027-02-28');
});

test('CRM demo data remains isolated and supports current and preceding 30-day reports', () => {
  const today = '2028-03-01';
  const { customers, deals, meetings } = seed(today);
  const byId = new Map(customers.map((c) => [c.id, c]));
  for (const rows of [customers, deals, meetings]) {
    assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
  }
  assert.ok(customers.some((c) => c.due && c.due < today));
  assert.ok(customers.some((c) => c.due === today));
  for (const c of customers) {
    assert.match(c.email, /\.example$/);
    assert.ok(c.created <= today);
    for (const [i, h] of c.history.entries()) {
      const date = dayKey(new Date(h.at));
      assert.ok(date >= c.created && date <= today, c.id);
      if (i) assert.ok(Date.parse(h.at) <= Date.parse(c.history[i - 1].at), c.id);
    }
  }
  assert.deepEqual(new Set(deals.map((d) => d.stage)), new Set(stages));
  for (const d of deals) {
    const c = byId.get(d.customerId);
    assert.ok(c, d.id);
    assert.ok(c.created <= d.created && d.created <= d.closeDate, d.id);
    if (['已赢单', '已失单'].includes(d.stage)) assert.ok(d.closeDate <= today, d.id);
  }
  for (const end of [today, shift(today, -30)]) {
    const start = shift(end, -29);
    assert.ok(customers.some((c) => c.created >= start && c.created <= end));
    assert.ok(deals.some((d) => d.stage === '已赢单' && d.closeDate >= start && d.closeDate <= end));
  }
  assert.ok(meetings.some((m) => dayKey(new Date(m.start)) === today));
  for (const m of meetings) {
    const c = byId.get(m.customerId);
    assert.ok(c, m.id);
    assert.ok(dayKey(new Date(m.start)) >= c.created, m.id);
  }
  customers[0].history.length = 0;
  assert.ok(seed(today).customers[0].history.length > 0);
});
