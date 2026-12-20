import markets from '../outreach/market-days.json' with { type: 'json' };

/** @type {Readonly<{limit:number, gap:number, wait:number, grace:number, cooldown:number}>} */
export const defaults = Object.freeze({ limit: 5, gap: 3, wait: 5, grace: 3, cooldown: 30 });
const dayMs = 86400000;
const normalize = (s) => s.trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
const names = new Map(),
  clocks = new Map();
const regions = ['en', 'zh-CN'].map((lang) => new Intl.DisplayNames([lang], { type: 'region' }));
// Accept the same market aliases as the outbound calendar. An ambiguous
// multi-market label is never sufficient evidence to recycle a customer.
const aliases = {
  GB: ['UK', 'Great Britain', 'England', 'Scotland', 'Wales', 'Northern Ireland'],
  AE: ['阿联酋', 'UAE', '阿拉伯联合酋长国'],
  SA: ['KSA', '沙特', 'Kingdom of Saudi Arabia'],
  TR: ['Turkey'],
  CZ: ['Czech Republic'],
  RU: ['Russian Federation'],
  NL: ['Holland'],
  VN: ['Viet Nam'],
  LA: ['Lao PDR'],
  PS: ['Palestine'],
  MM: ['Myanmar', 'Burma'],
  IR: ['Iran'],
};
for (const [code, market] of Object.entries(markets)) {
  for (const label of [code, ...regions.map((r) => r.of(code)), ...(aliases[code] || [])])
    names.set(normalize(label), market);
}

function instant(value) {
  // In particular, never interpret an operator's local date as a synced send.
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(value)
  )
    return NaN;
  const day = value.slice(0, 10);
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(day).toISOString().slice(0, 10) === day ? ms : NaN;
}

export function cooldownUntil(country, whenISO, cooldown = defaults.cooldown) {
  // All markets get the same elapsed time in the public pool, including holidays.
  const end = instant(whenISO) + cooldown * dayMs;
  return Number.isSafeInteger(cooldown) && cooldown >= 0 && Number.isFinite(new Date(end).getTime())
    ? new Date(end).toISOString()
    : '';
}

function marketDate(market, zone, time) {
  if (!market || !Number.isFinite(time)) return '';
  let date = '';
  try {
    for (const tz of market.zones.includes(zone) ? [zone] : market.zones) {
      if (!clocks.has(tz))
        clocks.set(
          tz,
          new Intl.DateTimeFormat('sv-SE', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }),
        );
      const value = clocks.get(tz).format(time);
      if (!market.closed[value.slice(0, 4)] || (date && date !== value)) return '';
      date = value;
    }
  } catch {
    return '';
  }
  return date;
}

function after(market, day, days) {
  if (!day || !Number.isSafeInteger(days) || days < 1) return '';
  let ms = Date.parse(day);
  while (days > 0) {
    // Iterate calendar dates rather than adding 24h to a local timestamp across DST.
    const date = new Date((ms += dayMs));
    day = date.toISOString().slice(0, 10);
    const holidays = market.closed[day.slice(0, 4)];
    if (!holidays) return '';
    if (
      !market.weekend.includes(date.getUTCDay()) &&
      !holidays.split(' ').includes(day.slice(5).replace('-', ''))
    )
      days--;
  }
  return day;
}

const human = new Set(['电话', '即时通讯', '现场沟通', '有效沟通', '收到回信', '历史回信', '客户回复']);
const kinds = new Set(['sent', 'reply', 'bounce', 'auto', 'ticket', 'contact']);
const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : '');

export function evaluateCycle(customer, data = {}, rules = defaults, now = Date.now()) {
  const config = { ...defaults, ...rules };
  const market = names.get(normalize(String(customer.country || '')));
  const day = (time) => marketDate(market, customer.zone, time);
  const time = typeof now === 'string' ? instant(now) : Number(now);
  const today = day(time);
  const assigned = customer.pool?.state === 'assigned' || !!customer.pool?.assignedAt;
  const start = assigned ? instant(customer.pool?.assignedAt) : -Infinity;
  const records = new Map(),
    replies = new Set(),
    failed = new Set();
  let ambiguous = assigned && (!Number.isFinite(start) || start > time);
  for (const event of customer.mailEvents || []) {
    const at = instant(event?.at);
    const id = typeof event?.id === 'string' ? event.id.trim() : '';
    if (!Number.isFinite(at) || at > time || !kinds.has(event.kind) || !id) {
      ambiguous = true;
      continue;
    }
    const old = records.get(id);
    if (old && (old.at !== at || old.kind !== event.kind || old.originalId !== event.originalId))
      ambiguous = true;
    records.set(id, { ...event, at });
    if (event.kind === 'reply' || event.kind === 'contact') replies.add(at);
    if (event.kind === 'bounce') failed.add(event.originalId);
  }
  for (const id of failed) if (records.get(id)?.kind !== 'sent') ambiguous = true;
  for (const event of customer.history || []) {
    if (!human.has(event.kind)) continue;
    const at = instant(event.at);
    if (!Number.isFinite(at) || at > time) ambiguous = true;
    else replies.add(at);
  }
  // History and the mailbox can contain the same incoming message. Sales
  // notes alone cannot prove an email was sent, even if tagged "邮件".
  const sent = [...records]
    .filter(([id, e]) => e.kind === 'sent' && !failed.has(id))
    .map(([, e]) => e.at)
    .sort((a, b) => a - b);
  const latest = [...replies].sort((a, b) => b - a)[0];
  const result = {
    count: 0,
    total: sent.length,
    firstSent: iso(sent[0]),
    lastSent: iso(sent.at(-1)),
    replyCount: replies.size,
    lastReply: iso(latest),
    reviewOn: '',
    autoOn: '',
    nextOn: '',
  };
  const state = (stage, reason) => ({ ...result, stage, reason });
  let last = '';
  for (const at of sent) {
    if (at <= start) continue;
    const date = day(at);
    if (!date || (last && !result.nextOn)) {
      ambiguous = true;
      break;
    }
    if (!last || date >= result.nextOn) result.count++;
    // A premature reminder cannot advance the counter or shorten the wait.
    last = date;
    result.nextOn = after(market, date, config.gap);
  }
  const related = (item) => item.customerId === customer.id;
  if (customer.status === '已停联' || customer.stopReason || customer.blocked)
    return state('protected', '已停联');
  if (customer.pool?.state === 'public') return state('protected', '已在公海');
  if (customer.status === '待我方回复' || latest >= start)
    return state('protected', '已有客户回复或有效沟通');
  if (data.deals?.some((d) => related(d) && d.stage !== '已失单'))
    return state('protected', '有在谈或已赢商机');
  if (data.meetings?.some((m) => related(m) && ['已确认', '邀约中'].includes(m.status)))
    return state('protected', '有进行中的会议安排');
  if (data.tasks?.some((t) => related(t) && !t.done)) return state('protected', '有未完成任务');
  if (customer.mailHold || data.partial || ambiguous)
    return state('unknown', customer.mailHold || '邮件或跟进记录待核实');
  if (!today || (last && !result.nextOn)) return state('unknown', '市场或工作日日历待核实');
  if (!Number.isSafeInteger(config.limit) || config.limit < 2) return state('unknown', '回收规则待核实');
  if (result.count < config.limit - 1) return state('normal', result.count ? '继续跟进' : '待首次联系');
  if (result.count < config.limit) return state('warn', '再计入一封将进入等待期');
  result.nextOn = '';
  result.reviewOn = after(market, last, config.wait);
  result.autoOn = after(market, result.reviewOn, config.grace);
  if (!result.autoOn) return state('unknown', '工作日日历或回收规则待核实');
  if (today < result.reviewOn) return state('wait', '等待客户回复');
  if (today < result.autoOn) return state('review', '请核实沟通记录并转入公海');
  return state('auto', '等待和复核期均已结束');
}
