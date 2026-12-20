import { owners, dayKey, shift, clock, type Data, type Customer, type Meeting, type Task } from './model';
import { defaults, evaluateCycle, cooldownUntil } from '../lib/crm/cycle.mjs';
import { handoffWork } from '../lib/crm/handoff.mjs';

export function demoWorkspace(base: Data, today: string): Data {
  if (base.members) return base;
  const customers = base.customers.map((c, i): Customer => ({
    ...c,
    domain: c.email.split('@')[1],
    grade: ['A', 'S', 'A', 'B', 'C', '未评级'][i % 6],
    intent: c.status === '已停联' ? '低' : ['高', '中', '高', '未知', '中', '低'][i % 6],
    products: i === 0 ? ['X60', 'F20'] : [c.product],
    tags: i === 0 ? ['迪拜展厅', '渠道合作'] : [],
    stopReason: c.status === '已停联' ? '已停止销售跟进' : '',
    contacts: [
      {
        name: c.contact,
        title: i === 0 ? '采购经理' : '',
        role: '主要联系人',
        email: c.email,
        phone: c.phone,
        whatsapp: '',
        linkedin: '',
      },
      ...(i === 0
        ? [
            {
              name: 'Omar Hamid',
              title: '技术主管',
              role: '技术评估',
              email: 'omar@arvello.example',
              phone: '',
              whatsapp: '',
              linkedin: '',
            },
          ]
        : []),
    ],
  }));
  const tasks = [
    '确认迪拜海运费用',
    '整理首批 6 台设备的培训计划',
    '准备康复中心现场演示',
    '核对样机借用周期',
    '发送新版产品资料',
    '整理经销商问答',
  ].map((title, i) => {
    const c = customers[[0, 0, 1, 2, 3, 0][i]];
    return {
      id: 'action-' + i,
      title,
      owner: c.owner,
      customerId: c.id,
      due: shift(today, [-1, 0, 0, 1, 4, -2][i]),
      done: i === 5,
    };
  });
  const time = (offset: number, hour = 8) =>
    shift(today, offset) + 'T' + String(hour).padStart(2, '0') + ':00:00.000Z';
  const names = [
    'Cobalt Fitness',
    'Mira Athletics',
    'Seabrook Sports',
    'Eden Fit Labs',
    'Forma District',
    'Kitewell Health',
    'Atlas Motion Lab',
  ];
  names.forEach((name, i) => {
    const domain = 'sample-' + i + '.example',
      owner = owners[(i + 1) % owners.length];
    const c: Customer = {
      id: 'pool-' + i,
      name,
      owner,
      initialOwner: owner,
      contact: 'Purchasing',
      country: '阿联酋',
      zone: 'Asia/Dubai',
      email: 'team@' + domain,
      domain,
      phone: '',
      source: 'Dot 拓客',
      type: '器材经销商',
      product: 'X60',
      created: shift(today, -90),
      status: '等客户回复',
      summary: '健身器材经销商，关注体测产品。',
      next: '',
      due: '',
      history: [],
      mailEvents: [],
    };
    let last = i < 2 ? -2 : i === 2 ? -9 : i === 3 ? -41 : i === 6 ? -52 : -14;
    // Keep one fictional review item available even across local holidays.
    if (i === 2) {
      for (let offset = -6; offset >= -26; offset--) {
        const mailEvents = Array.from({ length: 5 }, (_, k) => ({
          at: time(offset - (4 - k) * 12),
          kind: 'sent',
          id: String(k),
        }));
        if (evaluateCycle({ ...c, mailEvents }, {}, defaults, Date.parse(time(0))).stage === 'review') {
          last = offset;
          break;
        }
      }
    }
    const length = i === 0 ? 4 : 5;
    for (let k = 0; k < length; k++) {
      const at = time(last - (length - 1 - k) * (i === 2 ? 12 : 8));
      c.mailEvents!.push({ id: 'out-' + i + '-' + k, at, kind: 'sent' });
      c.history.unshift({
        at,
        kind: k ? '销售已回信' : '首封发信',
        text: k ? '跟进 X60 试用需求' : '介绍 X60 渠道合作',
      });
    }
    if (i >= 3) {
      const releasedAt = time(i === 3 ? -32 : i === 6 ? -42 : -3);
      c.pool = {
        state: 'public',
        releasedAt,
        priorOwner: owner,
        reason: '多次联系后未获回复',
        times: 1,
        availableAt: cooldownUntil(c.country, releasedAt, 30),
      };
      c.owner = '';
      c.history.unshift({ at: releasedAt, kind: '转入公海', text: owner + ' · ' + c.pool.reason });
      if (i === 6) {
        c.pool.state = 'assigned';
        c.pool.assignedAt = time(-8);
        c.owner = owners[1];
        c.history.unshift({ at: time(-8), kind: '公海分配', text: c.owner + ' · 原负责人 ' + owner });
      }
      if (i >= 5) {
        c.history.unshift({ at: time(-1), kind: '收到回信', text: '请提供 X60 代理政策及演示安排。' });
        c.mailEvents!.push({ at: time(-1), kind: 'reply', id: 'in-' + i });
        c.status = '待我方回复';
      }
      if (i === 6) {
        c.history.unshift({
          at: time(-1, 10),
          kind: '有效沟通',
          text: '已发送渠道政策，客户确认希望安排演示。',
        });
        c.mailEvents!.push({ at: time(-1, 10), kind: 'sent', id: 'answer-' + i });
        c.status = '已跟进';
        c.due = today;
        c.next = '落实演示时间';
      }
    }
    customers.push(c);
  });
  return {
    ...base,
    rules: { ...defaults },
    customers,
    tasks,
    members: owners.map((name, i) => ({
      name,
      email: name.split(' ')[0].toLowerCase() + '@nexbody.example',
      login: String(10000 + i),
      role: i === 0 ? 'admin' : 'sales',
      active: true,
      notify: true,
    })),
    canManage: true,
    deals: base.deals.map((d, i) =>
      i === 0 ? { ...d, quantity: 6, probability: 70, quoteVersion: 'V2', validUntil: shift(today, 2) } : d,
    ),
  };
}

export const handoff: (before: Data, next: Data, now?: number) => Data = handoffWork;
export type AlertItem = {
  c: Customer;
  title: string;
  kind: '待回复' | '跟进' | '会议' | '报价' | '待分配' | '邮件';
  due: string;
  task?: Task;
  meeting?: Meeting;
  dealId?: string;
  priority: number;
  owner: string;
};
export function alerts(data: Data, today: string, now = Date.now()) {
  const rows: AlertItem[] = [];
  const windows: Record<string, number> = { S: 3, A: 7, B: 15, C: 30 };
  for (const c of data.customers) {
    if (c.status === '已停联' || c.pool?.state === 'public') continue;
    const add = (
      kind: AlertItem['kind'],
      title: string,
      due: string,
      priority: number,
      opts: Partial<AlertItem> = {},
    ) => rows.push({ c, kind, title, due, priority, owner: c.owner, ...opts });
    if (!c.owner) add('待分配', '分配客户负责人', '', 4);
    const cycle = evaluateCycle(c, data, data.rules, now);
    if (c.owner && cycle.stage === 'warn')
      add('跟进', '已计入 ' + cycle.count + ' 封未回复，下一封后将进入等待期', cycle.nextOn, 3);
    if (c.owner && ['review', 'auto'].includes(cycle.stage))
      add('跟进', '待回收 · 请核实往来并移入客户公海', cycle.reviewOn, 1);
    if (c.status === '待我方回复')
      add(
        '待回复',
        c.history.find((h) => ['收到回信', '客户回复', '历史回信'].includes(h.kind))?.text ||
          '客户已回复，请查看往来',
        '',
        0,
      );
    if (c.due && c.due <= today) add('跟进', c.next || '按约定跟进', c.due, 2);
    const days = windows[c.grade || ''];
    if (!c.due && days && c.status !== '待我方回复') {
      const at = c.history.find((h) =>
        /^(邮件|电话|即时通讯|现场沟通|跟进|会议 · 已完成|客户回复|收到回信|销售已回信|历史回信)$/.test(
          h.kind,
        ),
      )?.at;
      const date = at ? dayKey(new Date(at)) : c.created;
      if (date && shift(date, days) <= today)
        add('跟进', c.grade + ' 级客户已满 ' + days + ' 天无沟通记录', shift(date, days), 3);
    }
    for (const t of data.tasks || [])
      if (t.customerId === c.id && !t.done && t.due <= today)
        add('跟进', t.title, t.due, 2, { task: t, owner: t.owner });
    for (const m of data.meetings)
      if (m.customerId === c.id && ['已确认', '邀约中', '未出席'].includes(m.status)) {
        const day = dayKey(new Date(m.start)),
          ended = Date.parse(m.start) + (m.minutes || 30) * 60000 <= now;
        const owner = m.owner || c.owner;
        if (m.status === '未出席' && !m.note)
          add('会议', '未出席，请记录后续安排 · ' + m.title, day, 3, { meeting: m, owner });
        if (m.status === '未出席') continue;
        if (day <= shift(today, 1))
          add(
            '会议',
            (ended ? '核对结果并补纪要' : m.status === '邀约中' ? '待确认' : clock(m.start)) +
              ' · ' +
              m.title,
            day,
            ended ? 2 : 1,
            { meeting: m, owner },
          );
        if (
          !ended &&
          m.status === '已确认' &&
          m.reminders?.length !== 0 &&
          data.members &&
          !data.members.some((r) => r.name === owner && r.notify && r.active && r.email)
        )
          add('邮件', '未配置可接收提醒的会议负责人', day, 1, { meeting: m, owner });
      }
    for (const d of data.deals)
      if (
        d.customerId === c.id &&
        !d.stage.startsWith('已') &&
        d.validUntil &&
        d.validUntil <= shift(today, 3)
      )
        add(
          '报价',
          (d.validUntil < today ? '报价已过期' : '报价即将到期') + ' · ' + d.title,
          d.validUntil,
          3,
          { dealId: d.id },
        );
  }
  return rows.sort((a, b) => a.priority - b.priority || a.due.localeCompare(b.due));
}

export function changes(before: Data, after: Data) {
  const ops = [];
  for (const type of ['members', 'customers', 'deals', 'tasks', 'meetings'] as const) {
    const key = (r: { login: string } | { id: string }) => ('login' in r ? r.login : r.id);
    const previous = new Map((before[type] || []).map((r) => [key(r), r] as const));
    for (const item of after[type] || []) {
      const id = key(item),
        old = previous.get(id);
      // Other members all have a redacted login in a sales view. They are not editable here.
      if (type === 'members' && !id && before.canManage === false) continue;
      if (JSON.stringify(old) === JSON.stringify(item)) continue;
      if ('history' in item) {
        const { history, ...value } = item;
        delete value.pool;
        delete value.initialOwner;
        delete value.transfers;
        delete value.mailHold;
        delete value.mailEvents;
        delete value.promotedProduct;
        const oldCount = old && 'history' in old ? old.history.length : 0;
        ops.push({ type, id, value, entries: history.slice(0, Math.max(0, history.length - oldCount)) });
      } else ops.push({ type, id, value: item });
    }
  }
  for (const t of before.tasks || [])
    if (!after.tasks?.some((x) => x.id === t.id)) ops.push({ type: 'tasks', id: t.id, value: null });
  return ops;
}
