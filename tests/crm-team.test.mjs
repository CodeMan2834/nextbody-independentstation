import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildSync } from 'esbuild';
import { initialize, load, recycle, save, scope } from '../src/lib/crm/workspace.mjs';
import { defaults, evaluateCycle } from '../src/lib/crm/cycle.mjs';
import { insertRow, freshProgress } from '../src/lib/outreach/store.mjs';
import { randomUUID } from 'node:crypto';
import { receive } from '../src/lib/outreach/conversation.mjs';
const { outputFiles } = buildSync({
  stdin: {
    contents: "export * from './operations';export * from './source';export * from './seed'",
    resolveDir: join(process.cwd(), 'src/crm'),
  },
  format: 'esm',
  platform: 'node',
  bundle: true,
  write: false,
});
const { snapshot, alerts, handoff, changes, demoWorkspace, seed } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
);
const lead = {
  name: 'Lead',
  email: 'lead@nexbodyfit.com',
  login: '101',
  role: 'admin',
  active: true,
  notify: false,
};
const sales = { ...lead, name: 'Sales', email: 'sales@nexbodyfit.com', login: '102', role: 'sales' };
const draft = {
  company: 'Acme',
  business_email: 'hi@acme.example',
  domain: 'acme.example',
  country: 'UAE',
  added: '2026-01-01',
};
async function setup(t) {
  // @libsql/client uses one pooled connection for :memory:, including transactions.
  const db = createClient({ url: ':memory:' });
  t.after(() => db.close());
  await db.executeMultiple(readFileSync(new URL('../db/outreach.sql', import.meta.url), 'utf8'));
  await db.execute(insertRow(draft, { ...freshProgress, owner: lead.name }, 'queued', '2026-01-01'));
  await initialize(db, lead);
  const read = async (login = '101') => scope(await load(db, snapshot), login);
  const change = async (fn, login = '101') => {
    const { data, version } = await read(login),
      next = structuredClone(data);
    fn(next);
    return save(db, login, { version, ops: changes(data, next) }, snapshot);
  };
  await change((d) => d.members.push(sales));
  return { db, read, change };
}
test('CRM keeps ownership server-side, persists records and blocks stale edits and impersonation', async (t) => {
  const { read, change, db } = await setup(t);
  const prior = await read();
  assert.equal((await read('102')).data.customers.length, 0);
  await assert.rejects(read('4321'), /权限/);
  await assert.rejects(
    change((d) => d.members.push({ ...sales, name: 'Fake', login: '105' }), '102'),
    /权限/,
  );
  await change((d) => {
    d.customers[0].owner = 'Sales';
    d.customers[0].grade = 'A';
    d.customers[0].history.unshift({ at: '', text: '交接', kind: '资料变更' });
  });
  const c = (await read('102')).data.customers[0];
  assert.equal(c.grade, 'A');
  assert.match(c.history[0].text, /Lead/);
  await assert.rejects(
    change((d) => (d.customers[0].owner = 'Lead'), '102'),
    /主管/,
  );
  await assert.rejects(
    change((d) => d.customers[0].history.unshift({ kind: '收到回信', at: '', text: 'not synced' }), '102'),
    /手工/,
  );
  await assert.rejects(
    save(db, '101', { version: prior.version, ops: [{ type: 'tasks', id: 't', value: null }] }, snapshot),
    /已变化/,
  );
  await change((d) => {
    d.customers[0].intent = '高';
    d.tasks.push({
      id: randomUUID(),
      customerId: c.id,
      owner: 'Sales',
      title: 'send quote',
      due: '2027-01-03',
      done: false,
    });
  }, '102');
  assert.equal((await read()).data.tasks.length, 1);
  await db.execute(
    "INSERT INTO outreach_received VALUES ('msg','acme.example','2030-01-05T13:00:00Z','收到回信','Test','Hi')",
  );
  const synced = (await read()).data.customers[0];
  assert.equal(synced.status, '待我方回复');
  assert.equal(synced.intent, '高');
  await change((d) => {
    d.customers[0].status = '已停联';
    d.customers[0].stopReason = '退订';
  }, '102');
  const {
    rows: [r],
  } = await db.execute('SELECT blocked,mail_state FROM outreach_companies');
  assert.equal(r.blocked, 1);
  assert.equal(r.mail_state, 'draft');
  await assert.rejects(
    change((d) => (d.customers[0].status = '待首次联系')),
    /停联/,
  );
});
test('CRM batch integrity, new customer exclusion from Dot, and member email validation', async (t) => {
  const { read, change, db } = await setup(t);
  const customer = {
    ...(await read()).data.customers[0],
    id: randomUUID(),
    name: 'Abc',
    domain: 'abc.example',
    email: 'hello@abc.example',
    source: '展会',
  };
  await assert.rejects(
    change((d) => {
      d.customers.push(customer);
      d.tasks.push({
        id: randomUUID(),
        owner: 'Lead',
        title: 'fail',
        due: '2027-01-02',
        done: false,
        customerId: 'absent',
      });
    }),
    /关联/,
  );
  assert.equal((await read()).data.customers.length, 1);
  await change((d) => d.customers.push(customer));
  const r = await db.execute(
    insertRow(
      { ...draft, company: 'ABC intl', domain: 'abc.example', business_email: 'xyz@abc.example' },
      freshProgress,
      'queued',
      '2026-01-01',
    ),
  );
  assert.equal(r.rowsAffected, 0);
  await assert.rejects(change((d) => (d.members[1].email = 'nonemployee@example.com')));
  assert.equal((await read()).data.members[1].email, sales.email);
});
test('CRM shared assignments expose only the assigned work and allow completion exactly once', async (t) => {
  const { db, read, change } = await setup(t);
  const customerId = draft.domain,
    id = randomUUID();
  const task = {
    id,
    customerId,
    title: '报价',
    owner: sales.name,
    due: '2027-01-03',
    done: false,
    result: 'private notes',
  };
  const hidden = { ...task, id: randomUUID(), owner: lead.name, title: 'unrelated work' };
  const meeting = {
    id: randomUUID(),
    customerId,
    title: '产品说明',
    start: '2027-01-04T11:00:00.000Z',
    status: '已确认',
    minutes: 30,
    owner: lead.name,
    attendees: [sales.name],
    mode: '现场拜访',
    place: 'Hall 1',
    note: 'private notes',
  };
  await change((d) => {
    d.tasks.push(task, hidden);
    d.meetings.push(meeting, { ...meeting, id: randomUUID(), attendees: [], title: 'other meeting' });
  });
  const first = await read(sales.login);
  assert.deepEqual(first.data.customers, []);
  assert.deepEqual(first.data.meetings, []);
  assert.deepEqual(first.data.tasks, []);
  assert.deepEqual(first.collab, [
    {
      type: 'tasks',
      id,
      company: draft.company,
      customerId,
      title: task.title,
      due: task.due,
      canComplete: true,
    },
    {
      type: 'meetings',
      id: meeting.id,
      company: draft.company,
      customerId,
      title: meeting.title,
      start: meeting.start,
      place: meeting.place,
      status: meeting.status,
      canComplete: false,
    },
  ]);
  assert.deepEqual((await read()).collab, []);
  const complete = (view, taskId = id, value = true) =>
    save(
      db,
      sales.login,
      { version: view.version, ops: [{ type: 'complete', id: taskId, value }] },
      snapshot,
    );
  await assert.rejects(complete(first, hidden.id), /只能完成/);
  await assert.rejects(complete(first, meeting.id), /只能完成/);
  await assert.rejects(complete(first, id, { title: 'override' }), /只能完成/);
  await assert.rejects(
    save(
      db,
      sales.login,
      { version: first.version, ops: [{ type: 'tasks', id, value: { ...task, done: true } }] },
      snapshot,
    ),
    /权限/,
  );
  await change((d) => {
    d.tasks.find((r) => r.id === id).title = '报价修改';
  });
  await assert.rejects(complete(first), /已变化/);
  const pending = await read(sales.login);
  await complete(pending);
  await assert.rejects(complete(pending), /已变化/);
  const next = await read(sales.login);
  assert.equal(next.collab.length, 1);
  await assert.rejects(complete(next), /只能完成/);
  const saved = (await read()).data.tasks.find((row) => row.id === id);
  assert.deepEqual(saved, { ...task, title: '报价修改', done: true });
  const audit = (await db.execute('SELECT actor, operations FROM crm_audit ORDER BY id DESC LIMIT 1'))
    .rows[0];
  assert.equal(audit.actor, sales.login);
  assert.deepEqual(JSON.parse(audit.operations), [['tasks', id, '协作完成']]);
  await change((d) => {
    const m = d.meetings.find((x) => x.id === meeting.id);
    m.attendees = [];
    m.owner = sales.name;
  });
  assert.equal((await read(sales.login)).collab[0].id, meeting.id);
  await change((d) => {
    d.meetings.find((x) => x.id === meeting.id).status = '已取消';
  });
  assert.deepEqual((await read(sales.login)).collab, []);
  await change((d) => {
    d.tasks.find((x) => x.id === id).done = false;
    d.customers[0].status = '已停联';
  });
  assert.deepEqual((await read(sales.login)).collab, []);
});

test('CRM sales staff can create their own tasks but cannot assign to another colleague', async (t) => {
  const { read, change } = await setup(t);
  await change((d) => {
    d.customers[0].owner = sales.name;
  });
  const task = {
    id: randomUUID(),
    customerId: draft.domain,
    title: '客户资料',
    due: '2027-02-01',
    done: false,
    owner: lead.name,
  };
  await assert.rejects(
    change((d) => d.tasks.push(task), sales.login),
    /主管/,
  );
  await change((d) => d.tasks.push({ ...task, owner: sales.name }), sales.login);
  await assert.rejects(
    change((d) => {
      d.tasks[0].owner = lead.name;
    }, sales.login),
    /主管/,
  );
  assert.equal((await read()).data.tasks[0].owner, sales.name);
});

test('CRM customer edits do not freeze the outreach queue status or stale mail banners', async (t) => {
  const { db, read, change } = await setup(t);
  const customer = async () => (await read()).data.customers[0];
  await change((d) => {
    d.customers[0].grade = 'A';
  });
  assert.match((await customer()).summary, /已排队/);
  await db.execute("UPDATE outreach_companies SET mail_state='sending'");
  assert.match((await customer()).summary, /发送中/);
  await change((d) => {
    d.customers[0].summary += ' · 需要样机';
  });
  await db.execute(
    "UPDATE outreach_companies SET mail_state='sent', message_id='sent-1', submitted_at='2027-01-02'",
  );
  const sent = await customer();
  assert.equal(sent.status, '等客户回复');
  assert.doesNotMatch(sent.summary, /排队|发送中|发信结果待确认/);
  assert.match(sent.summary, /需要样机/);
  assert.equal(sent.grade, 'A');
  await change((d) => {
    d.customers[0].status = '已跟进';
    d.customers[0].history.unshift({ kind: '电话', text: '已联系', at: '' });
  });
  assert.equal((await customer()).status, '已跟进');
});

test('handoff keeps completed items attached to their original owner, alerts respect agreed dates', () => {
  const today = '2027-03-01',
    data = demoWorkspace(seed(today), today);
  const c = data.customers[0],
    target = data.members[1].name;
  const next = structuredClone(data);
  next.customers[0].owner = target;
  const moved = handoff(data, next, Date.parse(today));
  assert.ok(moved.tasks.filter((t) => t.customerId === c.id && !t.done).every((t) => t.owner === target));
  assert.equal(moved.tasks.find((t) => t.done).owner, c.owner);
  assert.equal(moved.meetings.find((m) => m.customerId === c.id).owner, c.owner);
  assert.ok(alerts(data, today).every((x) => x.c.status !== '已停联'));
  assert.ok(alerts(data, today).some((x) => x.kind === '报价'));
});

test('CRM only links additional mail after an explicit supervisor grant, with no overreach from a seller', async (t) => {
  const { read, change, db } = await setup(t);
  const prior = process.env.CRM_TEAM_ENABLED;
  process.env.CRM_TEAM_ENABLED = 'true';
  t.after(() => {
    if (prior === undefined) delete process.env.CRM_TEAM_ENABLED;
    else process.env.CRM_TEAM_ENABLED = prior;
  });
  const peer = 'manager@other.example';
  await change((d) => {
    d.customers[0].owner = 'Sales';
    d.customers[0].contacts = [
      { name: 'Manager', email: peer, phone: '', title: '', role: '', whatsapp: '', linkedin: '' },
    ];
  });
  await assert.rejects(
    change((d) => (d.customers[0].approvedEmails = [peer]), '102'),
    /主管/,
  );
  const msg = {
    subject: 'Demo request',
    text: 'A demo',
    from: { value: [{ address: peer }] },
    messageId: '<demo-1>',
    date: '2031-03-01',
  };
  await receive(db, msg, 'raw');
  assert.equal((await db.execute('SELECT * FROM outreach_received')).rows.length, 0);
  await change((d) => (d.customers[0].approvedEmails = [peer]));
  await receive(db, msg, 'raw');
  assert.equal((await read('102')).data.customers[0].status, '待我方回复');
  await receive(
    db,
    {
      ...msg,
      messageId: '<demo-2>',
      date: '2031-03-02',
      from: { value: [{ address: 'ling@nexbodyfit.com' }] },
      to: msg.from,
    },
    'out',
    'out',
  );
  assert.equal((await read('102')).data.customers[0].status, '等客户回复');
  await change((d) => {
    d.customers[0].grade = 'S';
    d.customers[0].approvedEmails = [];
  }, '102');
  const c = (await read('102')).data.customers[0];
  assert.deepEqual(c.approvedEmails, [peer]);
  assert.equal(c.history.filter((h) => h.kind === '收到回信').length, 1);
  assert.equal(
    (await db.execute('SELECT count(*) n FROM outreach_received WHERE domain IS NOT NULL')).rows[0].n,
    0,
  );
});

test('transfers keep durationless legacy meetings intact and synchronize the owner to outreach', async (t) => {
  const { db, read } = await setup(t);
  await db.execute(
    `UPDATE outreach_companies SET progress=json_set(progress,'$.meeting',json('{"when":"2030-01-03T12:00:00Z","mode":"线上","status":"已确认","zone":"Asia/Shanghai"}'))`,
  );
  const { data, version } = await read(),
    next = structuredClone(data);
  next.customers[0].owner = 'Sales';
  const ops = changes(data, handoff(data, next));
  assert.equal(ops.length, 1);
  await save(db, '101', { ops, version }, snapshot);
  assert.equal((await read('102')).data.meetings[0].minutes, 0);
  assert.equal(
    (await db.execute("SELECT json_extract(progress,'$.owner') owner FROM outreach_companies")).rows[0].owner,
    'Sales',
  );
});

test('notification preference changes are restricted to the signed-in profile', async (t) => {
  const { db, read } = await setup(t);
  const { version } = await read('102');
  const submit = (id, value) => save(db, '102', { version, ops: [{ type: 'notify', id, value }] }, snapshot);
  await assert.rejects(submit('101', true), /本人/);
  await assert.rejects(submit('102', { role: 'admin' }), /本人/);
  await submit('102', true);
  assert.equal((await read()).data.members.find((m) => m.login === '102').notify, true);
  assert.equal((await read('102')).data.canManage, false);
});

function poolCommands({ db, read }) {
  return async (type, value, login = lead.login, id = draft.domain, prior) => {
    const { version } = prior || (await read(login));
    return save(db, login, { version, ops: [{ type, id, value }] }, snapshot);
  };
}

test('only a supervisor can change the policy, and changes invalidate old views for all roles', async (t) => {
  const ctx = await setup(t);
  const run = poolCommands(ctx);
  const first = await ctx.read(sales.login);
  assert.deepEqual(first.data.rules, defaults);
  const updated = { ...defaults, wait: 7, gap: 4 };
  await assert.rejects(run('rules', updated, sales.login, 'recycle'), /主管/);
  for (const gap of [0, 1.5, 16, '4']) {
    await assert.rejects(run('rules', { ...updated, gap }, lead.login, 'recycle'), /整数/);
  }
  await run('rules', updated, lead.login, 'recycle');
  assert.deepEqual((await ctx.read(sales.login)).data.rules, updated);
  await assert.rejects(run('notify', true, sales.login, sales.login, first), /已变化/);
  assert.equal((await ctx.read(sales.login)).data.members.find((x) => x.login === sales.login).notify, false);
});

test('release removes the record from the seller, locks edits and preserves audited reassignment', async (t) => {
  const ctx = await setup(t);
  const { read, db, change } = ctx;
  const run = poolCommands(ctx);
  await assert.rejects(run('release', '提前回收', sales.login), /无权|权限/);
  await assert.rejects(run('release', '尚在队列'), /首封/);
  await db.execute("UPDATE outreach_companies SET mail_state='draft'");
  await change((d) => {
    d.customers[0].owner = sales.name;
  });
  await assert.rejects(run('release', '  ', sales.login), /原因/);
  const prior = await read(sales.login);
  const before = await read();
  await assert.rejects(
    save(
      db,
      sales.login,
      {
        version: prior.version,
        ops: [
          { type: 'release', id: draft.domain, value: '回收' },
          { type: 'notify', id: sales.login, value: true },
        ],
      },
      snapshot,
    ),
    /单独/,
  );
  await run('release', '客户希望更换负责人', sales.login);
  const c = (await read()).data.customers[0];
  assert.equal(c.owner, '');
  assert.equal(c.pool.state, 'public');
  assert.equal(c.pool.priorOwner, sales.name);
  assert.equal(c.pool.times, 1);
  assert.equal(Date.parse(c.pool.availableAt) - Date.parse(c.pool.releasedAt), 30 * 86400000);
  assert.equal(c.history[0].kind, '转入公海');
  assert.deepEqual((await read(sales.login)).data.customers, []);
  assert.deepEqual((await read(sales.login)).collab, []);
  const progress = async () =>
    JSON.parse((await db.execute('SELECT progress FROM outreach_companies')).rows[0].progress);
  assert.equal((await progress()).crmPublic, 1);
  assert.equal((await progress()).owner, '');
  await assert.rejects(run('release', '重复提交', sales.login, draft.domain, prior), /已变化/);
  await assert.rejects(run('assignPool', lead.name, lead.login, draft.domain, before), /已变化/);
  await assert.rejects(run('assignPool', lead.name, sales.login), /无权|主管/);
  await assert.rejects(run('assignPool', lead.name), /分配条件|冷却/);
  await assert.rejects(
    change((d) => {
      d.customers[0].owner = lead.name;
    }),
    /公海/,
  );
  await assert.rejects(
    change((d) =>
      d.tasks.push({
        id: randomUUID(),
        owner: lead.name,
        customerId: draft.domain,
        title: '不可绕过分配',
        due: '2027-02-01',
        done: false,
      }),
    ),
    /公海/,
  );
  await db.execute(
    "UPDATE crm_record SET payload=json_set(payload,'$.pool.availableAt','2000-01-01T00:00:00Z') WHERE kind='customers'",
  );
  await assert.rejects(run('assignPool', sales.name), /原负责人/);
  await assert.rejects(run('assignPool', 'absent'), /在职成员/);
  await run('assignPool', lead.name);
  const assigned = (await read()).data.customers[0];
  assert.equal(assigned.owner, lead.name);
  assert.equal(assigned.pool.state, 'assigned');
  assert.equal(assigned.status, '待首次联系');
  assert.ok(assigned.history.some((h) => h.kind === '公海分配'));
  assert.ok(assigned.history.some((h) => h.kind === '转入公海'));
  assert.equal((await progress()).crmPublic, 0);
  assert.equal((await progress()).owner, lead.name);
  assert.equal((await read(sales.login)).data.customers.length, 0);
  await change((d) => {
    d.customers[0].grade = 'A';
  });
  assert.deepEqual((await read()).data.customers[0].pool, assigned.pool);
});

test('a customer reply during cooldown permits reassignment and remains visible to the new seller', async (t) => {
  const ctx = await setup(t);
  const run = poolCommands(ctx);
  await ctx.db.execute("UPDATE outreach_companies SET mail_state='draft'");
  await run('release', '退回公海');
  const prior = await ctx.read();
  const sent = new Date(Date.parse(prior.data.customers[0].pool.releasedAt) + 1).toISOString();
  const incoming = (id, kind) =>
    ctx.db.execute({
      sql: "INSERT INTO outreach_received VALUES (?, 'acme.example', ?, ?, 'Subject', 'Text')",
      args: [id, sent, kind],
    });
  await incoming('ticket', '工单通知');
  await assert.rejects(run('assignPool', sales.name), /分配条件|冷却/);
  await incoming('real', '收到回信');
  await run('assignPool', sales.name);
  const customer = (await ctx.read(sales.login)).data.customers[0];
  assert.equal(customer.status, '待我方回复');
  assert.equal(customer.owner, sales.name);
  assert.equal(customer.mailEvents.filter((e) => e.kind === 'reply').length, 1);
  await assert.rejects(run('release', '不能忽略回信', sales.login), /来信/);
});

test('recycle requires recent complete sync, is idempotent and preserves the original mail history', async (t) => {
  const ctx = await setup(t);
  const { db, read } = ctx;
  const time = Date.parse('2026-11-30T08:00:00Z');
  const run = () => recycle(db, snapshot, time);
  await db.execute(
    "UPDATE outreach_companies SET mail_state='sent',message_id='first',submitted_at='2026-11-02T08:00:00Z'",
  );
  for (const day of ['05', '10', '13', '18']) {
    await db.execute({
      sql: "INSERT INTO outreach_received VALUES (?,'acme.example',?,'销售已回信','Follow-up','Hello')",
      args: ['out' + day, '2026-11-' + day + 'T08:00:00Z'],
    });
  }
  const setSync = async (ago) =>
    db.execute({
      sql: "INSERT OR REPLACE INTO outreach_sync VALUES ('checked',?)",
      args: [new Date(time - ago).toISOString()],
    });
  const { data } = await read();
  const cycle = evaluateCycle(data.customers[0], data, data.rules, time);
  assert.equal(cycle.count, 5);
  assert.equal(cycle.stage, 'auto');
  assert.equal(await run(), 0);
  await setSync(7200001);
  assert.equal(await run(), 0);
  await setSync(-1000);
  assert.equal(await run(), 0);
  await setSync(60000);
  await db.execute("INSERT INTO outreach_sync VALUES ('mail-progress','partial')");
  assert.equal(await run(), 0);
  await db.execute("DELETE FROM outreach_sync WHERE key='mail-progress'");
  assert.equal(await run(), 1);
  assert.equal(await run(), 0);
  const current = (await read()).data.customers[0];
  assert.equal(current.pool.state, 'public');
  assert.equal(current.pool.times, 1);
  assert.equal(current.mailEvents.length, 5);
  assert.equal((await db.execute("SELECT count(*) n FROM crm_audit WHERE actor='system'")).rows[0].n, 1);
});

const opportunity = () => ({
  id: randomUUID(),
  customerId: draft.domain,
  product: 'X60',
  title: 'X60 经销',
  qualification: '明确询盘',
  created: '2026-11-03',
  value: 0,
  closeDate: '',
  stage: '需求确认',
});

test('opportunity creation requires qualification, ownership, unique active deals and amount and date at negotiation', async (t) => {
  const ctx = await setup(t);
  const { read, db, change } = ctx;
  const run = poolCommands(ctx);
  await db.execute("UPDATE outreach_companies SET mail_state='draft'");
  await change((d) => {
    d.customers[0].owner = sales.name;
  });
  const deal = opportunity();
  await assert.rejects(
    change((d) => d.deals.push({ ...deal, qualification: undefined }), sales.login),
    /依据/,
  );
  for (const stage of ['商务报价', '合同谈判', '已赢单', '商务洽谈']) {
    await assert.rejects(change((d) => d.deals.push({ ...deal, stage }), sales.login));
  }
  await change((d) => d.deals.push({ ...deal, owner: lead.name }), sales.login);
  assert.equal((await read()).data.deals[0].owner, sales.name);
  assert.equal((await read(sales.login)).data.deals[0].id, deal.id);
  await assert.rejects(
    change((d) => d.deals.push(opportunity()), sales.login),
    /同名/,
  );
  await assert.rejects(run('release', '业务处理中', sales.login), /商机/);
  await change(
    (d) => Object.assign(d.deals[0], { stage: '商务洽谈', value: 15000, closeDate: '2027-03-01' }),
    sales.login,
  );
  await assert.rejects(
    change((d) => {
      d.deals[0].stage = '已失单';
    }, sales.login),
  );
  await change((d) => Object.assign(d.deals[0], { stage: '已失单', reason: '预算' }), sales.login);
  await run('release', '项目结束', sales.login);
  assert.deepEqual((await read(sales.login)).data.deals, []);
  assert.equal((await read()).data.deals[0].stage, '已失单');
});

test('both legacy commercial stages render as 商务洽谈, retaining amounts and identifiers', async (t) => {
  const { db, read, change } = await setup(t);
  const rows = ['商务报价', '合同谈判'].map((stage, i) => ({
    ...opportunity(),
    stage,
    title: '合同 ' + i,
    value: 5000 + i,
    closeDate: '2027-01-01',
  }));
  for (const row of rows) {
    await db.execute({
      sql: "INSERT INTO crm_record VALUES ('deals',?,?)",
      args: [row.id, JSON.stringify(row)],
    });
  }
  const actual = (await read()).data.deals;
  for (const row of rows)
    assert.deepEqual(
      actual.find((r) => r.id === row.id),
      { ...row, stage: '商务洽谈' },
    );
  assert.deepEqual((await read(sales.login)).data.deals, []);
  await change((d) => {
    d.deals[0].value = 6000;
  });
  assert.equal((await read()).data.deals[0].value, 6000);
});

test('manual release cannot ignore open tasks, planned meetings or opt-outs', async (t) => {
  const ctx = await setup(t);
  const { db, change } = ctx;
  const run = poolCommands(ctx);
  await db.execute("UPDATE outreach_companies SET mail_state='draft'");
  await change((d) =>
    d.tasks.push({
      id: randomUUID(),
      owner: lead.name,
      customerId: draft.domain,
      title: '准备报价',
      due: '2027-02-01',
      done: false,
    }),
  );
  await assert.rejects(run('release', '尝试移出'), /任务/);
  await change((d) => {
    d.tasks[0].done = true;
    d.meetings.push({
      id: randomUUID(),
      owner: lead.name,
      customerId: draft.domain,
      title: '产品演示',
      start: '2027-02-03T11:00:00Z',
      minutes: 45,
      status: '邀约中',
      mode: '线上',
      note: '',
    });
  });
  await assert.rejects(run('release', '尝试移出'), /会议/);
  await change((d) => {
    d.meetings[0].status = '已取消';
    d.customers[0].status = '已停联';
    d.customers[0].stopReason = '退订';
  });
  await assert.rejects(run('release', '尝试移出'), /停联/);
});
