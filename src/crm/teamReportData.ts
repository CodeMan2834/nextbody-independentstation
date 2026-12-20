import type { Customer, Deal, Data } from './model';

export type Entry = {
  customer: Customer;
  day: string;
  owner: string;
  note: string;
  deal?: Deal;
  minutes?: number;
};
const keys = [
  'created',
  'qualified',
  'newDeals',
  'converted',
  'won',
  'lost',
  'pipeline',
  'overdue',
  'response',
  'returned',
  'assigned',
  'revived',
] as const;
export type Metric = (typeof keys)[number];
export type Row = { name: string } & Record<Metric, Entry[]>;

function emptyRow(name: string): Row {
  return {
    name,
    created: [],
    qualified: [],
    newDeals: [],
    converted: [],
    won: [],
    lost: [],
    pipeline: [],
    overdue: [],
    response: [],
    returned: [],
    assigned: [],
    revived: [],
  };
}
const beijingDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });
function dateKey(value: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return '';
  return value.length === 10 ? value : beijingDate.format(new Date(value));
}

function poolHistory(customer: Customer) {
  const events = customer.history
    .filter((h) => h.kind === '转入公海' || h.kind === '公海分配')
    .map((h) => ({ at: h.at, released: h.kind === '转入公海', name: h.text.split(' · ')[0], note: h.text }));
  const pool = customer.pool;
  if (pool) {
    if (!events.some((e) => e.released && e.at === pool.releasedAt))
      events.push({ at: pool.releasedAt, released: true, name: pool.priorOwner, note: pool.reason });
    if (
      pool.state === 'assigned' &&
      pool.assignedAt &&
      !events.some((e) => !e.released && e.at === pool.assignedAt)
    )
      events.push({ at: pool.assignedAt, released: false, name: customer.owner, note: '公海分配' });
  }
  return events.filter((e) => dateKey(e.at)).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

// Each cell stores its source records, so the headline and drilldown always agree.
export function teamReport(data: Pick<Data, 'customers' | 'deals' | 'members'>, from: string, today: string) {
  const byOwner = new Map<string, Row>();
  const rowFor = (owner: string) => {
    const name = owner || '待确认';
    if (!byOwner.has(name)) byOwner.set(name, emptyRow(name));
    return byOwner.get(name)!;
  };
  for (const member of data.members || []) if (member.active && member.role === 'sales') rowFor(member.name);
  const inPeriod = (day: string) => !!day && from <= day && day <= today;
  const dealsByCustomer = new Map<string, Deal[]>();
  for (const deal of data.deals) {
    if (!dealsByCustomer.has(deal.customerId)) dealsByCustomer.set(deal.customerId, []);
    dealsByCustomer.get(deal.customerId)!.push(deal);
  }
  for (const customer of data.customers) {
    const deals = dealsByCustomer.get(customer.id) || [];
    const events = poolHistory(customer);
    const transfers = (customer.transfers || []).filter((t) => dateKey(t.at));
    const assignments = [
      ...transfers,
      ...events.map((event) => ({ at: event.at, owner: event.released ? '' : event.name })),
    ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const firstOwner =
      customer.initialOwner ??
      (transfers.length ? '' : events.find((e) => e.released)?.name || customer.owner);
    const isPublic = customer.pool?.state === 'public';
    const ownerAt = (at: string) => {
      let owner = firstOwner;
      for (const event of assignments) {
        if (Date.parse(event.at) > Date.parse(at)) break;
        owner = event.owner;
      }
      return owner;
    };
    const add = (key: Metric, owner: string, day: string, note: string, extra: Partial<Entry> = {}) => {
      rowFor(owner)[key].push({ customer, day, owner, note, ...extra });
    };
    if (!isPublic && customer.owner) rowFor(customer.owner);
    const created = dateKey(customer.created);
    if (inPeriod(created)) {
      add('created', firstOwner, created, customer.source);
      if (deals.some((d) => dateKey(d.created) >= created && dateKey(d.created) <= today))
        add('converted', firstOwner, created, '已产生商机');
    }
    if (!isPublic && customer.status !== '已停联' && customer.due && customer.due < today)
      add('overdue', customer.owner, customer.due, customer.next || '跟进到期');
    for (const deal of deals) {
      const start = dateKey(deal.created),
        closed = dateKey(deal.closeDate);
      const owner = deal.owner || ownerAt(deal.created);
      if (inPeriod(start)) add('newDeals', owner, start, deal.title, { deal });
      if (deal.stage === '已赢单' || deal.stage === '已失单') {
        if (inPeriod(closed))
          add(deal.stage === '已赢单' ? 'won' : 'lost', owner, closed, deal.title, { deal });
      } else if (!isPublic) add('pipeline', customer.owner, start, deal.title, { deal });
    }

    // A recorded qualification is stronger evidence than an unclassified inbox reply.
    const qualified = customer.history
      .filter((h) => h.kind === '有效沟通' && dateKey(h.at))
      .map((h) => ({ at: h.at, owner: ownerAt(h.at), note: h.text }));
    if (!qualified.length) {
      for (const d of deals)
        if (d.qualification === '有效回复' && dateKey(d.created))
          qualified.push({ at: d.created, owner: d.owner || ownerAt(d.created), note: d.title });
    }
    qualified.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const first = qualified.find((q) => inPeriod(dateKey(q.at)));
    if (first) add('qualified', first.owner, dateKey(first.at), first.note);

    const mails = (customer.mailEvents || [])
      .filter((m) => m.at?.includes('T') && dateKey(m.at) && dateKey(m.at) <= today)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const incoming = mails.find((m) => m.kind === 'reply');
    if (incoming && inPeriod(dateKey(incoming.at))) {
      const sent = mails.find(
        (m) =>
          m.kind === 'sent' &&
          Date.parse(m.at) > Date.parse(incoming.at) &&
          !mails.some((b) => b.kind === 'bounce' && b.originalId === m.id),
      );
      if (sent)
        add('response', sent.owner || ownerAt(sent.at), dateKey(incoming.at), '首封来信至首次回信', {
          minutes: (Date.parse(sent.at) - Date.parse(incoming.at)) / 60000,
        });
    }
    for (const event of events) {
      const day = dateKey(event.at);
      if (!inPeriod(day)) continue;
      add(event.released ? 'returned' : 'assigned', event.name, day, event.note);
      if (event.released) continue;
      const handoff = assignments.find((a) => Date.parse(a.at) > Date.parse(event.at));
      const reply = qualified.find(
        (q) =>
          Date.parse(q.at) >= Date.parse(event.at) &&
          dateKey(q.at) <= today &&
          (!handoff || Date.parse(q.at) < Date.parse(handoff.at)),
      );
      if (reply) add('revived', event.name, dateKey(reply.at), reply.note);
    }
  }
  const rows = [...byOwner.values()].sort(
    (a, b) =>
      b.newDeals.length - a.newDeals.length ||
      b.created.length - a.created.length ||
      a.name.localeCompare(b.name),
  );
  const team = emptyRow('全团队');
  for (const key of keys) team[key] = rows.flatMap((row) => row[key]);
  return { rows, team };
}

export function rate(n: number, d: number) {
  return d ? ((100 * n) / d).toFixed(1).replace(/\.0$/, '') + '%' : '—';
}
export function duration(minutes: number) {
  if (minutes < 1) return '<1 分钟';
  if (minutes < 60) return Math.round(minutes) + ' 分钟';
  return (minutes / 60).toFixed(1).replace(/\.0$/, '') + ' 小时';
}
export function average(entries: Entry[]) {
  return entries.length
    ? duration(entries.reduce((sum, e) => sum + (e.minutes || 0), 0) / entries.length)
    : '—';
}
