import { z } from 'zod';
import { matchUnassigned } from './match.mjs';
import { keys, checkAdmission } from './admission.mjs';
import { defaults } from './cycle.mjs';
import { transition, canRecycle } from './pool.mjs';
import { handoffWork } from './handoff.mjs';
import { createHash } from 'node:crypto';
import { accessSchema, emailAddress } from './access.mjs';

import { snapshot as inbox, statement as sql } from '../outreach/store.mjs';

const t = (n = 180) => z.string().max(n);
const required = (n = 180) => t(n).trim().min(1);
const id = required(253).regex(/^[a-zA-Z0-9_.-]+$/);
const date = z.iso.date(),
  day = z.union([z.literal(''), date]);
const email = z.union([z.literal(''), z.email().max(254)]);
const contact = z.strictObject({
  name: t(),
  email,
  phone: t(),
  role: t(),
  title: t(),
  whatsapp: t(),
  linkedin: t(500),
});
const schemas = {
  members: z.strictObject({
    login: z.string().regex(/^[1-9]\d{0,18}$/),
    name: required(100),
    role: z.enum(['admin', 'sales', 'operations']),
    email: z
      .email()
      .max(120)
      .regex(/@nexbodyfit\.com$/i),
    notify: z.boolean(),
    active: z.boolean(),
  }),
  customers: z.strictObject({
    id,
    name: required(),
    country: required(),
    approvedEmails: z.array(z.email()).max(50).optional(),
    zone: t(100).refine((s) => {
      try {
        if (s) new Intl.DateTimeFormat('en', { timeZone: s });
        return true;
      } catch {
        return false;
      }
    }),
    type: required(),
    source: t(),
    owner: t(100),
    contact: t(),
    email,
    phone: t(),
    product: t(),
    created: day,
    status: required(),
    next: t(1000),
    due: day,
    summary: t(10000),
    domain: t(253).optional(),
    city: t().optional(),
    scale: t().optional(),
    requirements: t(4000).optional(),
    stopReason: t(1000).optional(),
    meetingHint: t(500).optional(),
    grade: z.enum(['S', 'A', 'B', 'C', '未评级', '']).optional(),
    intent: z.enum(['高', '中', '低', '未知', '']).optional(),
    tags: z.array(t()).max(50).optional(),
    products: z.array(t()).max(30).optional(),
    contacts: z.array(contact).max(50).optional(),
  }),
  deals: z
    .strictObject({
      id,
      customerId: id,
      title: required(300),
      product: required(),
      stage: z.enum(['需求确认', '演示试用', '商务洽谈', '已赢单', '已失单']),
      qualification: z.enum(['有效回复', '明确询盘', '现场或电话确认']).optional(),
      owner: t(100).optional(),
      value: z.number().nonnegative().max(999999999),
      closeDate: day,
      created: date,
      currency: z.enum(['USD', 'EUR', 'CNY']).optional(),
      quantity: z.number().int().positive().max(999999).optional(),
      quoteVersion: t(40).optional(),
      validUntil: day.optional(),
      probability: z.number().int().min(0).max(100).optional(),
      competitor: t(120).optional(),
      reason: t(500).optional(),
    })
    .refine(
      (d) =>
        (!d.closeDate || d.closeDate >= d.created) &&
        (d.stage !== '已失单' || (!!d.closeDate && !!d.reason?.trim())) &&
        (!['商务洽谈', '已赢单'].includes(d.stage) || (d.value > 0 && !!d.closeDate)),
    ),
  tasks: z.strictObject({
    id,
    customerId: id,
    title: required(500),
    owner: required(100),
    due: date,
    done: z.boolean(),
    result: t(4000).optional(),
    dealId: t(253).optional(),
  }),
  meetings: z
    .strictObject({
      id,
      customerId: id,
      title: required(300),
      start: z.iso.datetime(),
      minutes: z.number().int().min(5).max(600),
      mode: required(80),
      status: z.enum(['邀约中', '已确认', '已取消', '已完成', '未出席']),
      note: t(4000),
      place: t(600).optional(),
      owner: t(100).optional(),
      attendees: z.array(required(100)).max(30).optional(),
      reminders: z
        .array(z.union([z.literal(1440), z.literal(30)]))
        .max(2)
        .optional(),
      dealId: t(253).optional(),
    })
    .refine((m) => m.status !== '已完成' || !!m.note.trim()),
};
// Positive allowlist shared by the operations view and its separate write contract.
// A new field in CRM (including a nested contact field) is private by default.
const profileContact = contact.pick({
  name: true,
  email: true,
  phone: true,
  role: true,
  title: true,
  whatsapp: true,
  linkedin: true,
});
const profile = schemas.customers
  .pick({
    id: true,
    name: true,
    country: true,
    zone: true,
    source: true,
    type: true,
    owner: true,
    contact: true,
    email: true,
    phone: true,
    product: true,
    domain: true,
    city: true,
    scale: true,
    products: true,
  })
  .extend({ contacts: z.array(profileContact).max(50).optional() });
const fieldsOf = (object, schema) =>
  Object.fromEntries(
    Object.keys(schema.shape)
      .filter((key) => Object.hasOwn(object, key))
      .map((key) => [key, object[key]]),
  );
function basicCustomer(c) {
  const item = fieldsOf(c, profile);
  if (c.contacts) item.contacts = c.contacts.map((person) => fieldsOf(person, profileContact));
  return {
    ...item,
    created: c.created,
    status: '',
    next: '',
    due: '',
    summary: '',
    history: [],
  };
}
const write = z.strictObject({
  version: t(64),
  ops: z
    .array(
      z.strictObject({
        type: z.enum([
          'members',
          'customers',
          'profile',
          'deals',
          'meetings',
          'tasks',
          'complete',
          'notify',
          'rules',
          'release',
          'assignPool',
        ]),
        id,
        value: z.unknown(),
        link: id.optional(),
        fromReview: z.boolean().optional(),
        entries: z
          .array(z.strictObject({ at: t(60), kind: required(80), text: t(12000) }))
          .max(10)
          .optional(),
      }),
    )
    .min(1)
    .max(2000),
});
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status, publicMessage: message });
};
export const enabled = (env = process.env) =>
  env.CRM_EMAIL_ENABLED === 'true' &&
  !!env.RESEND_API_KEY &&
  /^[a-z0-9._+-]+@nexbodyfit\.com$/i.test(env.CRM_REMINDER_FROM || '') &&
  (!env.VERCEL_ENV || env.VERCEL_ENV === 'production');
export async function initialize(db, admin, adapt) {
  const root = schemas.members.parse(admin);
  await db.batch(
    [
      'CREATE TABLE IF NOT EXISTS crm_record (kind TEXT NOT NULL, ident TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)), PRIMARY KEY(kind,ident))',
      'CREATE TABLE IF NOT EXISTS crm_audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor TEXT NOT NULL, operations TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS crm_exclusion (identity TEXT PRIMARY KEY)',
      'CREATE TABLE IF NOT EXISTS crm_lead_review (domain TEXT PRIMARY KEY, dismissed_at TEXT NOT NULL, actor TEXT NOT NULL)',
      // Legacy training snapshots simulate mail progress without joining real accounts.
      ...(adapt?.formal
        ? [
            `CREATE TRIGGER IF NOT EXISTS crm_no_requeue BEFORE UPDATE OF mail_state ON outreach_companies
      WHEN NEW.mail_state IN ('queued','sending') AND EXISTS(SELECT 1 FROM crm_exclusion WHERE identity IN
        ('d:'||lower(NEW.domain),'n:'||lower(trim(NEW.company)),'e:'||lower(trim(NEW.email))))
      BEGIN SELECT RAISE(IGNORE); END`,
          ]
        : []),
      ...accessSchema,
      // Keep Dot intake's INSERT ... ON CONFLICT DO NOTHING duplicate count accurate, even on a concurrent submission.
      `CREATE TRIGGER IF NOT EXISTS crm_guard BEFORE INSERT ON outreach_companies
      WHEN EXISTS(SELECT 1 FROM crm_exclusion WHERE identity IN ('d:'||lower(NEW.domain),'n:'||lower(trim(NEW.company)),'e:'||lower(NEW.email)))
      BEGIN SELECT RAISE(IGNORE); END`,
      sql(
        "INSERT INTO crm_record SELECT 'members',?,? WHERE NOT EXISTS(SELECT 1 FROM crm_record WHERE kind='members')",
        root.login,
        JSON.stringify(root),
      ),
    ],
    'write',
  );
}
const norm = (s) => (s || '').trim().toLowerCase();
const titleKey = (s) => norm(s.normalize('NFKC')).replace(/\s+/g, ' ');
const byId = (x) => x.login || x.id;
function version(data) {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

// The old overlay copied the transient outbound-mail banner into the editable notes.
// Keep custom text, and refresh only that exact generated label from the live source.
const mailBanners = new Set(['首封邮件已排队，请勿重复发送', '首封邮件发送中', '发信结果待确认']);
function importedSummary(saved, source) {
  if (saved === undefined) return source;
  const current = source.split(' · ').find((s) => mailBanners.has(s));
  return saved
    .split(' · ')
    .map((s) => (mailBanners.has(s) ? current : s))
    .filter((s) => s !== undefined)
    .join(' · ');
}
export async function load(db, adapt) {
  const mailbox = await inbox(db);
  const list = await db.execute('SELECT * FROM crm_record ORDER BY kind, ident');
  const accepted = new Set(list.rows.filter((r) => r.kind === 'customers').map((r) => r.ident));
  const source = adapt.formal ? adapt(mailbox, accepted) : adapt(mailbox);
  const data = { ...source.data, tasks: [], members: [] };
  const records = new Map();
  const index = Object.fromEntries(
    Object.entries(data).map(([k, items]) => [k, new Map(items.map((item, i) => [item.id, i]))]),
  );
  const imported = new Map(data.customers.map((c) => [c.id, c]));
  for (const row of list.rows) {
    const item = JSON.parse(row.payload),
      kind = row.kind;
    records.set(kind + ':' + row.ident, item);
    if (kind === 'policy') continue;
    if (kind === 'deals' && ['商务报价', '合同谈判'].includes(item.stage)) item.stage = '商务洽谈';
    const idx = index[kind].get(row.ident);
    if (idx === undefined)
      data[kind].push(kind === 'customers' ? { ...item, summary: item.summary ?? '' } : item);
    else if (kind === 'customers') {
      const base = imported.get(row.ident);
      // Mirror transfers and suppressions to outreach, but show a single activity in CRM.
      const mirrored = new Set(item.history.map((e) => e.at));
      const history = [
        ...item.history,
        ...base.history.filter(
          (e) => !(mirrored.has(e.at) && e.kind === '拓客记录' && /^CRM (负责人更新|停联)/.test(e.text)),
        ),
      ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      const mail = base.history.find((e) =>
        ['收到回信', '历史回信', '销售已回信', '退信通知', '硬退信'].includes(e.kind),
      );
      const touch = item.history.find((e) =>
        ['电话', '即时通讯', '现场沟通', '邮件', '跟进', '有效沟通', '公海分配'].includes(e.kind),
      );
      const status =
        base.status === '已停联' || item.status === '已停联'
          ? '已停联'
          : !touch || (mail && Date.parse(mail.at) > Date.parse(touch.at))
            ? base.status
            : item.status;
      data.customers[idx] = {
        ...item,
        history,
        status,
        summary: importedSummary(item.summary, base.summary),
        meetingHint: base.meetingHint,
        ...(base.promotedProduct ? { promotedProduct: base.promotedProduct } : {}),
        stopReason: base.stopReason || item.stopReason || '',
      };
    } else data[kind][idx] = item;
  }

  const approved = new Map(
    data.customers.flatMap((c) => (c.approvedEmails || []).map((address) => [address, c.id])),
  );
  const matched = matchUnassigned(data, mailbox.unmatched, approved);
  matched.rules = records.get('policy:recycle') || defaults;
  const raw = new Map(mailbox.items.map((x) => [x.domain, x]));
  const pending = new Set(
    mailbox.unmatched
      .filter(
        (x) =>
          x.kind !== '销售已回信' &&
          (!x.peer ||
            approved.get(norm(x.peer)) !== x.suggested ||
            x.reason === '联系人与邮件线程指向不同企业'),
      )
      .map((x) => x.suggested)
      .filter(Boolean),
  );
  for (const c of matched.customers) {
    const row = raw.get(c.id);
    const events = [];
    if (row?.mail_state === 'sent' && row.submitted_at)
      events.push({
        id: row.message_id || 'first:' + c.id,
        kind: 'sent',
        at: row.submitted_at,
      });
    if (row?.lastPersonalAt)
      events.push({
        id: 'legacy-contact',
        kind: 'contact',
        at: row.lastPersonalAt,
      });
    if (['queued', 'sending', 'uncertain'].includes(row?.mail_state))
      c.mailHold = '请先核实首封邮件的发送结果。';
    if (c.status === '退信待核实') c.mailHold = '请先核对退信原因和邮箱有效性。';
    if (pending.has(c.id)) c.mailHold = '存在待核实的回信，请先在拓客库确认归属。';
    for (const h of c.history) {
      const kind = {
        销售已回信: 'sent',
        收到回信: 'reply',
        历史回信: 'reply',
        退信通知: 'bounce',
        硬退信: 'bounce',
        自动回复: 'auto',
        工单通知: 'auto',
        已读回执: 'auto',
      }[h.kind];
      if (typeof kind === 'string') events.push({ kind, at: h.at, id: version([h.at, h.kind, h.text]) });
    }
    c.mailEvents = events;
  }
  return {
    data: matched,
    ...(adapt.formal ? { mailbox } : {}),
    imported,
    records,
    sync: source.sync,
    partial: source.partial,
  };
}
export function scope(state, login) {
  const { data, sync, partial } = state;
  const actor = data.members.find((m) => m.login === login && m.active);
  if (!actor) fail('此账号尚未获得团队访问权限。请联系主管核实企业邮箱。', 403);
  const admin = actor.role === 'admin';
  if (actor.role === 'operations') {
    const visible = {
      team: true,
      user: actor.name,
      operationsOnly: true,
      canManage: false,
      profileOwners: data.members.filter((m) => m.active && m.role !== 'operations').map((m) => m.name),
      customers: data.customers
        .filter((c) => c.pool?.state !== 'public' && c.status !== '已停联')
        .map(basicCustomer),
      meetings: [],
      tasks: [],
      deals: [],
    };
    return {
      data: visible,
      collab: [],
      version: version(visible),
      sync: '',
      partial: false,
    };
  }
  const customers = data.customers.filter(
      (c) => admin || (c.pool?.state !== 'public' && c.owner === actor.name),
    ),
    ids = new Set(customers.map((c) => c.id));
  const mine = (items) => items.filter((x) => ids.has(x.customerId));
  const visible = {
    customers,
    rules: data.rules,
    meetings: mine(data.meetings),
    tasks: mine(data.tasks),
    deals: mine(data.deals),
    members: data.members.map((m) => (admin || m.login === login ? m : { ...m, login: '', email: '' })),
    team: true,
    user: actor.name,
    canManage: admin,
    emailEnabled: enabled(),
  };
  // Personal assignments never confer access to a colleague's account or their correspondence.
  const collab = [];
  if (!admin) {
    const other = new Map(
      data.customers
        .filter((c) => !ids.has(c.id) && c.status !== '已停联' && c.pool?.state !== 'public')
        .map((c) => [c.id, c.name]),
    );
    for (const { id, title, owner, due, customerId, done } of data.tasks) {
      if (!done && owner === actor.name && other.has(customerId))
        collab.push({
          id,
          type: 'tasks',
          customerId,
          company: other.get(customerId),
          title,
          due,
          canComplete: true,
        });
    }
    for (const { id, title, customerId, start, place, status, owner, attendees } of data.meetings) {
      if (
        other.has(customerId) &&
        ['已确认', '邀约中'].includes(status) &&
        (owner === actor.name || attendees?.includes(actor.name))
      )
        collab.push({
          id,
          type: 'meetings',
          customerId,
          company: other.get(customerId),
          title,
          start,
          place,
          status,
          canComplete: false,
        });
    }
    collab.sort((a, b) => (a.start || a.due).localeCompare(b.start || b.due));
  }
  return {
    data: visible,
    collab,
    version: version({ visible, collab }),
    sync,
    partial,
  };
}
function poolWrites(state, next, op, login, at) {
  const writes = [];
  if (op.type === 'rules') {
    writes.push(
      sql("INSERT OR REPLACE INTO crm_record VALUES ('policy','recycle',?)", JSON.stringify(next.rules)),
    );
  } else {
    const c = next.customers.find((x) => x.id === op.id);
    const payload = {
      ...c,
      history: [c.history[0], ...(state.records.get('customers:' + op.id)?.history || [])],
    };
    delete payload.mailEvents;
    delete payload.promotedProduct;
    delete payload.mailHold;
    const base = state.imported.get(c.id);
    if (base) {
      if (base.summary === c.summary) delete payload.summary;
      writes.push(
        sql(
          "UPDATE outreach_companies SET progress=json_set(progress,'$.owner',?,'$.action',?,'$.due',?,'$.crmPublic',?),revision=revision+1 WHERE domain=?",
          c.owner,
          c.next,
          c.due,
          Number(c.pool.state === 'public'),
          c.id,
        ),
      );
    }
    writes.push(
      sql("INSERT OR REPLACE INTO crm_record VALUES ('customers',?,?)", c.id, JSON.stringify(payload)),
    );
  }
  writes.push(
    sql(
      'INSERT INTO crm_audit(at,actor,operations) VALUES(?,?,?)',
      at,
      login,
      JSON.stringify([[op.type, op.id, op.value]]),
    ),
  );
  return writes;
}

// Automatic release is confined to reconciliation, following a recent complete inbox scan.
export async function recycle(db, adapt, now = Date.now()) {
  const tx = await db.transaction('write');
  try {
    const state = await load(tx, adapt);
    const age = now - Date.parse(state.sync);
    const writes = [];
    let count = 0;
    if (!state.partial && age >= 0 && age <= 7200000) {
      for (const c of state.data.customers) {
        if (count >= 50 || !canRecycle(c, state.data, now)) continue;
        const op = {
          type: 'release',
          id: c.id,
          value: '连续 ' + state.data.rules.limit + ' 封未回复，复核期已过',
        };
        const next = transition(state.data, op, '系统自动回收', true, now, true);
        writes.push(...poolWrites(state, next, op, 'system', new Date(now).toISOString()));
        count++;
      }
    }
    if (writes.length) await tx.batch(writes);
    await tx.commit();
    return count;
  } finally {
    tx.close();
  }
}
export async function save(db, login, body, adapt, checkSession) {
  const { ops, version: expected } = write.parse(body);
  const tx = await db.transaction('write');
  try {
    if (checkSession) await checkSession(tx);
    const state = await load(tx, adapt),
      view = scope(state, login);
    if (expected !== view.version) fail('资料已变化，请刷新团队空间再提交。', 409);
    const { data, records, imported } = state;
    const confirmations = [];
    const actor = view.data.user,
      admin = view.data.canManage,
      operations = !!view.data.operationsOnly;
    if (
      ops.some((op) =>
        operations
          ? op.type !== 'profile' ||
            op.entries !== undefined ||
            op.link !== undefined ||
            op.fromReview !== undefined
          : op.type === 'profile',
      )
    )
      fail('运营仅可录入和维护客户基础资料。', 403);
    if (ops.some((op) => ['rules', 'release', 'assignPool'].includes(op.type))) {
      if (ops.length !== 1 || ops[0].entries) fail('公海操作需单独提交。');
      const next = transition(data, ops[0], actor, admin);
      await tx.batch(poolWrites(state, next, ops[0], login, new Date().toISOString()));
      await tx.commit();
      return;
    }
    const now = new Date().toISOString(),
      writes = [],
      audit = [],
      seen = new Set();
    const indexed = Object.fromEntries(
      Object.entries(data)
        .filter(([, rows]) => Array.isArray(rows))
        .map(([kind, rows]) => [kind, new Map(rows.map((r) => [byId(r), r]))]),
    );
    const active = (name) =>
      [...indexed.members.values()].some((m) => m.active && m.role !== 'operations' && m.name === name);
    const original = new Set(view.data.customers.map((c) => c.id));
    let transferred = false;
    for (const op of [...ops].sort(
      (a, b) => ['customers', 'members'].indexOf(b.type) - ['customers', 'members'].indexOf(a.type),
    )) {
      const { id, value } = op,
        type = op.type === 'profile' ? 'customers' : op.type,
        ref = (type === 'complete' ? 'tasks' : type) + ':' + id;
      if (seen.has(ref)) fail('同一条记录不能重复提交。');
      seen.add(ref);
      if (type === 'notify') {
        if (id !== login || typeof value !== 'boolean' || ops.length !== 1)
          fail('只能修改本人的消息订阅。', 403);
        const member = { ...indexed.members.get(login), notify: value };
        writes.push(
          sql(
            "UPDATE crm_record SET payload=? WHERE kind='members' AND ident=?",
            JSON.stringify(member),
            login,
          ),
        );
        audit.push(['members', login, value ? '开启通知' : '关闭通知']);
        continue;
      }
      if (type === 'complete') {
        const task = indexed.tasks.get(id);
        if (value !== true || op.entries || !view.collab.some((r) => r.canComplete && r.id === id))
          fail('只能完成分配给自己的协作任务。', 403);
        const done = { ...task, done: true };
        indexed.tasks.set(id, done);
        writes.push(
          sql("UPDATE crm_record SET payload=? WHERE kind='tasks' AND ident=?", JSON.stringify(done), id),
        );
        audit.push(['tasks', id, '协作完成']);
        continue;
      }
      const old = indexed[type].get(id);
      if ((type === 'customers' ? old : indexed.customers.get(old?.customerId))?.pool?.state === 'public')
        fail('请先从公海分配该客户。', 403);
      if (
        !admin &&
        (type === 'members' || (old && !original.has(type === 'customers' ? id : old.customerId)))
      )
        fail('没有修改权限。', 403);
      if (type === 'tasks' && value === null && old) {
        writes.push(sql("DELETE FROM crm_record WHERE kind='tasks' AND ident=?", id));
        indexed.tasks.delete(id);
        audit.push([type, id, '删除']);
        continue;
      }
      let item;
      if (operations) {
        const checked = profile.safeParse(value);
        if (!checked.success) fail('请检查客户资料，运营只能修改基础字段。');
        const base = checked.data;
        if (old && old.owner !== base.owner) fail('已有客户的负责人仅可由主管调整。', 403);
        if (!old && !active(base.owner)) fail('请为新客户选择在职负责人。');
        const initial = {
          status: '待首次联系',
          created: new Date(now).toLocaleDateString('sv-SE', {
            timeZone: 'Asia/Shanghai',
          }),
          next: '',
          due: '',
          summary: '',
        };
        // Keep stored progress intact. The live view can contain newer, derived mailbox fields.
        item = { ...(records.get(ref) || old || initial), ...base };
        delete item.mailHold;
        delete item.mailEvents;
        delete item.promotedProduct;
        if (old?.approvedEmails?.some((address) => !keys(item).has('e:' + address)))
          fail('已核实的联系人邮箱请由主管调整。', 403);
      } else item = schemas[type].parse(value);
      const linking = type === 'customers' && op.link && adapt.formal && admin;
      if (op.link && (!linking || old)) fail('请刷新并重新确认关联。', 409);
      if (byId(item) !== id || (!old && type !== 'members' && !linking && !z.uuid().safeParse(id).success))
        fail('记录编号无效。');
      if (type === 'members') {
        if (item.role === 'operations') item.notify = false;
        if (old && old.name !== item.name) fail('已建档成员姓名不可修改。');
        if (!emailAddress(item.email)) fail('请使用有效的内部企业邮箱。');
        if (id === login && norm(old?.email) !== norm(item.email)) fail('无法变更本人登录邮箱。', 403);
        if (id === login && (!item.active || item.role !== 'admin')) fail('不能停用或降级当前管理员。');
        if (
          [...indexed.members.values()].some(
            (m) => m.login !== id && (norm(m.name) === norm(item.name) || norm(m.email) === norm(item.email)),
          )
        )
          fail('成员姓名或邮箱已使用。');
      } else if (type === 'customers') {
        const linked = checkAdmission(state, admin, old, item, op, writes, now, confirmations);
        if (linked) imported.set(id, adapt.single(linked));
        if (old?.owner && !item.owner) fail('请使用移入公海并填写原因。');
        if (old?.pool) item.pool = old.pool;
        if (old?.transfers) item.transfers = old.transfers;
        if (old && old.owner !== item.owner) {
          transferred = true;
          item.transfers = [...(old.transfers || []), { at: now, owner: item.owner }];
        }
        item.initialOwner = old?.initialOwner || old?.owner || item.owner;
        if (!admin && !operations && item.owner !== actor) fail('只有主管可以转交客户。', 403);
        if (item.owner && item.owner !== old?.owner && !active(item.owner)) fail('负责人不可用。');
        if (old?.status === '已停联' && item.status !== '已停联') fail('停联记录禁止恢复。');
        if (old && old.created !== item.created) fail('建档日期不可修改。');
        if (imported.has(id) && item.domain !== id) fail('已关联拓客库的域名请保留原值。');
        const ids = keys(item),
          prior = old ? keys(old) : new Set();
        if (!admin && old?.approvedEmails) {
          const retain = old.approvedEmails.filter((addr) => ids.has('e:' + addr));
          item.approvedEmails = [...new Set([...retain, ...(item.approvedEmails || [])])];
        }
        if (
          item.approvedEmails?.some(
            (addr) =>
              !ids.has('e:' + addr) ||
              (!admin && !old?.approvedEmails?.includes(addr)) ||
              /@nexbodyfit\.com$/i.test(addr),
          )
        )
          fail('只能由主管授权已核实的外部联系人邮箱。', 403);
        for (const c of indexed.customers.values())
          if (c.id !== id && [...keys(c)].some((k) => ids.has(k) && !prior.has(k)))
            fail('公司、域名或联系人邮箱已建档。', 409);
        if (
          op.entries?.some((e) =>
            [
              '收到回信',
              '历史回信',
              '销售已回信',
              '自动回复',
              '退信通知',
              '硬退信',
              '工单通知',
              '已读回执',
              '转入公海',
              '公海分配',
              '客户回复',
            ].includes(e.kind),
          )
        )
          fail('不能手工写入邮箱同步记录。');
        const logs = (op.entries || []).map((e) => ({
          ...e,
          at: now,
          text: e.text + ' · ' + actor,
        }));
        if (linked)
          logs.unshift({
            at: now,
            kind: '关联拓客',
            text: '主管确认关联 ' + linked.domain + ' · ' + actor,
          });
        if (operations)
          logs.push({
            at: now,
            kind: '客户资料',
            text: (old ? '更新基础资料' : '录入客户') + ' · ' + actor,
          });
        item.history = [...logs, ...(records.get(ref)?.history || [])];
        original.add(id);
        if (!operations && imported.has(id) && imported.get(id).owner !== item.owner) {
          writes.push(
            sql(
              "UPDATE outreach_companies SET progress=json_set(progress,'$.owner',?),revision=revision+1 WHERE domain=?",
              item.owner,
              id,
            ),
          );
          writes.push(
            sql(
              'INSERT INTO outreach_history(domain,at,summary) VALUES(?,?,?)',
              id,
              now,
              'CRM 负责人更新 · ' +
                (old?.owner || '未分配') +
                ' → ' +
                (item.owner || '未分配') +
                ' · ' +
                actor,
            ),
          );
        }
        for (const identity of ids)
          writes.push(sql('INSERT OR IGNORE INTO crm_exclusion VALUES (?)', identity));
        if (item.status === '已停联' && imported.has(id) && old?.status !== '已停联') {
          writes.push(
            sql(
              "UPDATE outreach_companies SET blocked=1, mail_state=CASE WHEN mail_state='queued' THEN 'draft' ELSE mail_state END, revision=revision+1 WHERE domain=?",
              id,
            ),
          );
          writes.push(
            sql(
              'INSERT INTO outreach_history(domain,at,summary) VALUES(?,?,?)',
              id,
              now,
              'CRM 停联 · ' + actor + ' · ' + (item.stopReason || ''),
            ),
          );
        }
      } else {
        const c = indexed.customers.get(item.customerId);
        if (!c || !original.has(item.customerId) || (old && old.customerId !== item.customerId))
          fail('关联客户无效或无操作权限。', 403);
        if (c.pool?.state === 'public') fail('请先从公海分配该客户。', 403);
        if (type === 'deals') {
          if (!old && (!item.qualification || !c.owner)) fail('请确认归属和转商机依据。');
          item.owner = old?.owner || c.owner;
          if (old?.qualification) item.qualification = old.qualification;
          if (
            !item.stage.startsWith('已') &&
            [...indexed.deals.values()].some(
              (d) =>
                d.id !== id &&
                d.customerId === c.id &&
                !d.stage.startsWith('已') &&
                norm(d.product) === norm(item.product) &&
                titleKey(d.title) === titleKey(item.title),
            )
          )
            fail('此产品已有同名在谈商机。', 409);
        }
        if (!admin && type === 'tasks' && item.owner !== (old?.owner || actor))
          fail('只有主管可以转交任务。', 403);
        if (!old && c.status === '已停联') fail('该客户已停联。');
        if (item.dealId && indexed.deals.get(item.dealId)?.customerId !== item.customerId)
          fail('商机归属不符。');
        const historicalOwner =
          type === 'meetings' &&
          old &&
          old.start <= now &&
          item.owner === data.customers.find((c) => c.id === item.customerId)?.owner;
        if (
          (type !== 'deals' &&
            item.owner &&
            item.owner !== old?.owner &&
            !active(item.owner) &&
            !historicalOwner) ||
          item.attendees?.some((a) => !active(a))
        )
          fail('请选用有效成员。');
        if (item.status === '已确认' && item.reminders?.length !== 0 && !active(item.owner || c.owner))
          fail('请指定有效的内部会议负责人。');
      }
      indexed[type].set(id, item);
      audit.push([
        type,
        id,
        old ? '修改' : '新增',
        type === 'customers' && item.owner !== old?.owner ? [old?.owner || '', item.owner] : null,
      ]);
      // Omitting an unchanged generated summary keeps future inbox/queue updates visible.
      const payload =
        type === 'customers' && imported.get(id)?.summary === item.summary
          ? { ...item, summary: undefined }
          : item;
      writes.push(
        sql(
          'INSERT INTO crm_record VALUES (?,?,?) ON CONFLICT(kind,ident) DO UPDATE SET payload=excluded.payload',
          type,
          id,
          JSON.stringify(payload),
        ),
      );
    }
    if (confirmations.length)
      throw Object.assign(Error('Confirm outreach history'), {
        status: 409,
        publicMessage: '发现已有拓客记录，请先核对后关联。',
        confirmations,
      });
    // Apply the same transfer policy to partial submissions as to full browser edits.
    // Otherwise a former owner's open work would still grant them collaboration access.
    if (transferred) {
      const next = handoffWork(
        data,
        {
          customers: [...indexed.customers.values()],
          tasks: [...indexed.tasks.values()],
          meetings: [...indexed.meetings.values()],
        },
        Date.parse(now),
      );
      for (const type of ['tasks', 'meetings'])
        for (const item of next[type]) {
          if (item === indexed[type].get(item.id)) continue;
          indexed[type].set(item.id, item);
          writes.push(
            sql(
              'UPDATE crm_record SET payload=? WHERE kind=? AND ident=?',
              JSON.stringify(item),
              type,
              item.id,
            ),
          );
          audit.push([type, item.id, '随客户转交']);
        }
    }
    for (const m of indexed.members.values())
      if (
        (!m.active && data.members.some((x) => x.login === m.login && x.active)) ||
        (m.role === 'operations' && seen.has('members:' + m.login))
      ) {
        if (
          [...indexed.customers.values()].some((c) => c.owner === m.name) ||
          [...indexed.tasks.values()].some((t) => !t.done && t.owner === m.name) ||
          [...indexed.meetings.values()].some(
            (v) =>
              v.start > now &&
              ['已确认', '邀约中'].includes(v.status) &&
              (v.owner === m.name || v.attendees?.includes(m.name)),
          )
        )
          fail('请先转交该成员的客户、任务和未来会议。');
      }
    writes.push(
      sql('INSERT INTO crm_audit(at,actor,operations) VALUES (?,?,?)', now, login, JSON.stringify(audit)),
    );
    await tx.batch(writes);
    await tx.commit();
  } finally {
    tx.close();
  }
}
