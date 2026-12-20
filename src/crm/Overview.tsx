import { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  ArrowRight,
  ChevronRight,
  ChevronDown,
  CalendarDays,
  UsersRound,
  Video,
  Crosshair,
  Trophy,
  Clock3,
  CheckCheck,
  Phone,
  MapPin,
} from 'lucide-react';
import { dayKey, shift, dateLabel, clock, type Customer, type Props } from './model';
import { currencies, currencyOf, formatMoney, money } from './Commercial';
import { Avatar, Mark, Empty, Modal, Status, dueLabel, queue, group } from './Shared';
import './overview.css';

type Actions = Props & { go: (tab: number, q?: string) => void; follow: (id: string) => void };
const colors = [
  '#6455e9',
  '#14af98',
  '#4489ef',
  '#f5a33c',
  '#ce7388',
  '#6987b0',
  '#9671cf',
  '#408293',
  '#ae7d44',
];
function curve(points: number[][]) {
  return points
    .map(([x, y], i) => {
      if (!i) return 'M' + x + ' ' + y;
      const [a, b] = points[i - 1],
        mid = (x + a) * 0.5;
      return 'C' + mid + ' ' + b + ' ' + mid + ' ' + y + ' ' + x + ' ' + y;
    })
    .join(' ');
}
function gradient(id: string, c: string) {
  return (
    <defs>
      <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
        <stop stopColor={c} stopOpacity=".22" />
        <stop offset="100%" stopColor={c} stopOpacity=".015" />
      </linearGradient>
    </defs>
  );
}
type EventPoint = { day: string; value: number };
const count = (day: string) => ({ day, value: 1 });
function bins(events: EventPoint[], today: string, days: number, width: number) {
  const start = shift(today, 1 - days);
  return Array.from({ length: Math.ceil(days / width) }, (_, i) => {
    const a = shift(start, i * width),
      b = shift(a, width - 1);
    return {
      label: dateLabel(a) + (width > 1 ? ' – ' + dateLabel(b) : ''),
      day: dateLabel(b),
      value: events.reduce((t, e) => t + (e.day >= a && e.day <= b ? e.value : 0), 0),
    };
  });
}
function Metric({
  name,
  icon: Icon,
  events,
  n,
  today,
  days,
  onClick,
  currency,
}: {
  name: string;
  icon: typeof Video;
  events: EventPoint[];
  n: number;
  today: string;
  days: number;
  onClick: () => void;
  currency?: string;
}) {
  const vals = bins(events, today, days, days === 30 ? 3 : days === 60 ? 5 : 1).map((s) => s.value);
  const total = vals.reduce((s, v) => s + v, 0);
  const prev = bins(events, shift(today, -days), days, days)[0].value;
  const diff = prev ? Math.round((100 * (total - prev)) / prev) : null;
  const c = colors[n],
    id = 'mini' + n;
  const line = curve(
    vals.map((v, i) => [2 + (i * 94) / (vals.length - 1), 33 - (v * 28) / Math.max(...vals, 1)]),
  );
  const value = currency ? formatMoney(total, currency) : total.toLocaleString();
  return (
    <button
      className="metric sheet"
      onClick={onClick}
      title={name + ' · 上期 ' + (currency ? formatMoney(prev, currency) : prev)}
    >
      <div className="metricname">
        <i style={{ color: c, background: c + '18' }}>
          <Icon size={16} />
        </i>
        {name}
        <ChevronRight className="peek" size={15} />
      </div>
      <strong className={value.length > 10 ? 'long-amount' : ''}>{value}</strong>
      <div className="metric-bottom">
        <span>较上期</span>
        {diff == null ? (
          <span>—</span>
        ) : (
          <b className={diff < 0 ? 'down' : ''}>
            {diff < 0 ? <ArrowDownRight size={14} /> : diff > 0 ? <ArrowUpRight size={14} /> : null}
            {Math.abs(diff)}%
          </b>
        )}
      </div>
      <svg className="mini" viewBox="0 0 98 40" preserveAspectRatio="none" aria-hidden>
        {gradient(id, c)}
        <path d={line + ' L96 40 H2Z'} fill={'url(#' + id + ')'} />
        <path
          d={line}
          stroke={c}
          strokeWidth="2.1"
          fill="none"
          vectorEffect="non-scaling-stroke"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}

function Trend({
  a,
  b,
  today,
  days,
  readOnly,
}: {
  a: EventPoint[];
  b: EventPoint[];
  today: string;
  days: number;
  readOnly: boolean;
}) {
  const [focus, setFocus] = useState<number | null>(null);
  const [unit, setUnit] = useState(0);
  const step = unit === 1 ? 1 : days === 30 ? 3 : days === 60 ? 5 : 1;
  const sets = [a, b].map((s) => bins(s, today, days, step));
  const len = sets[0].length,
    max = Math.max(4, Math.ceil(Math.max(...sets.flat().map((p) => p.value)) / 4) * 4);
  const x = (i: number) => (i * 600) / (len - 1),
    y = (v: number) => 188 - (180 * v) / max;
  const names = ['新增客户', readOnly ? '会议场次' : '新增商机'];
  const ix = focus !== null ? Math.min(focus, len - 1) : null;
  return (
    <div className="sheet trend">
      <div className="sheet-head">
        <h2>增长趋势</h2>
        <label className="unit">
          {step === 1 ? '按天' : '每 ' + step + ' 天'}
          {days > 7 && (
            <>
              <ChevronDown size={14} />
              <select
                aria-label="趋势粒度"
                value={unit}
                onChange={(e) => {
                  setUnit(+e.target.value);
                  setFocus(null);
                }}
              >
                <option value="0">自动分组</option>
                <option value="1">按天</option>
              </select>
            </>
          )}
        </label>
      </div>
      <div className="chart-key">
        {names.map((s, i) => (
          <span key={s}>
            <i style={{ background: colors[i] }} />
            {s}
          </span>
        ))}
      </div>
      <div
        className="graph"
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setFocus(
            Math.max(0, Math.min(len - 1, Math.round(((e.clientX - box.left) / box.width) * (len - 1)))),
          );
        }}
        onPointerLeave={() => setFocus(null)}
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <div className="tick" key={i} style={{ top: (8 + i * 45) / 1.88 + '%' }}>
            <span>{(max * (4 - i)) / 4}</span>
          </div>
        ))}
        <svg
          viewBox="0 0 600 188"
          preserveAspectRatio="none"
          width="100%"
          height="100%"
          overflow="visible"
          role="img"
          aria-label={names.join('和') + '变化曲线'}
        >
          {sets.map((pts, n) => {
            const line = curve(pts.map(({ value }, i) => [x(i), y(value)]));
            return (
              <g key={n}>
                {gradient('curve' + n, colors[n])}
                <path d={line + ' V188 H0Z'} fill={'url(#curve' + n + ')'} />
                <path
                  d={line}
                  stroke={colors[n]}
                  strokeWidth={2.6}
                  fill="none"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            );
          })}
        </svg>
        {sets[0].map(
          ({ day }, i) =>
            (i === len - 1 || (len - 1 - i) % Math.ceil((len - 1) / 6) === 0 || i === 0) && (
              <span className="ticklabel" key={i} style={{ left: x(i) / 6 + '%' }}>
                {day}
              </span>
            ),
        )}
        {ix !== null && (
          <>
            <div className="guide" style={{ left: x(ix) / 6 + '%' }}>
              {sets.map((pts, n) => (
                <i key={n} style={{ top: y(pts[ix].value) / 1.88 + '%', background: colors[n] }} />
              ))}
            </div>
            <div
              className="chart-tip"
              style={{
                left: x(ix) / 6 + '%',
                transform: ix / (len - 1) > 0.54 ? 'translateX(calc(-100% - 9px))' : 'translateX(9px)',
              }}
            >
              {sets[0][ix].label}
              {sets.map((pts, n) => (
                <div key={n}>
                  {names[n]}
                  <b>{pts[ix].value}</b>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
function Breakdown({ customers, deals, readOnly, go, currency }: Actions & { currency: string }) {
  const active = deals.filter((d) => !d.stage.startsWith('已') && currencyOf(d) === currency);
  const pending = active.filter((d) => !(d.value > 0));
  const priced = active.filter((d) => d.value > 0);
  const labels = readOnly ? [...new Set(customers.map((c) => c.status))] : ['X60', 'OneScan', 'F20'];
  const values = labels.map((s) =>
    readOnly
      ? customers.filter((c) => c.status === s).length
      : priced.filter((d) => d.product === s).reduce((a, d) => a + d.value, 0),
  );
  const total = values.reduce((a, b) => a + b, 0);
  const [hi, setHi] = useState<number | null>(null);
  const val = (index: number | null) => {
    const value = index === null ? total : values[index];
    if (readOnly) return value;
    return !value && pending.some((d) => index === null || d.product === labels[index])
      ? '待估'
      : formatMoney(value, currency);
  };
  const jump = (i: number) => (readOnly ? go(2, labels[i]) : go(3, labels[i] + '|' + currency));
  return (
    <div className="sheet mix">
      <div className="sheet-head">
        <h2>
          {readOnly ? '客户状态' : '在谈商机分布'}
          {!readOnly && pending.length > 0 && <em title="待估商机暂不计入总额">{pending.length} 笔待估</em>}
        </h2>
        <button className="textlink" onClick={() => (readOnly ? go(2) : go(3, '|' + currency))}>
          {readOnly ? '客户' : '商机'}详情 <ArrowRight size={14} />
        </button>
      </div>
      <div className="donut-wrap">
        <div className="donut">
          <svg viewBox="0 0 160 160" aria-hidden>
            <circle cx="80" cy="80" r="67" stroke="#edf0f6" strokeWidth="18" fill="none" />
            {values.map((v, i) => {
              const angle = (values.slice(0, i).reduce((a, b) => a + b, 0) / (total || 1)) * 360 - 90;
              const pct = (v * 100) / (total || 1);
              return v > 0 ? (
                <circle
                  key={i}
                  cx="80"
                  cy="80"
                  r="67"
                  pathLength="100"
                  transform={'rotate(' + angle + ' 80 80)'}
                  fill="none"
                  stroke={colors[i]}
                  strokeWidth={hi === i ? 22 : 18}
                  strokeDasharray={Math.max(0.05, pct - (pct === 100 ? 0 : 0.55)) + ' 100'}
                  opacity={hi === null || hi === i ? 1 : 0.38}
                  onPointerEnter={() => setHi(i)}
                  onPointerLeave={() => setHi(null)}
                  onClick={() => jump(i)}
                />
              ) : null;
            })}
          </svg>
          <div>
            <strong className={String(val(hi)).length > 10 ? 'long-amount' : ''}>{val(hi)}</strong>
            {hi === null ? (readOnly ? '客户总数' : '在谈总额 · ' + currency) : labels[hi]}
          </div>
        </div>
        <div className="mix-key">
          {labels.map((s, i) => (
            <button
              key={s}
              onPointerEnter={() => setHi(i)}
              onPointerLeave={() => setHi(null)}
              onClick={() => jump(i)}
            >
              <span>
                <i style={{ background: colors[i] }} />
                {s}
              </span>
              <b>{val(i)}</b>
              <small>{total ? Math.round((values[i] * 100) / total) + '%' : '—'}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Tasks({ p, items, full = false }: { p: Actions; items: Customer[]; full?: boolean }) {
  return (
    <div className="taskrows">
      {!items.length ? (
        <Empty>当前没有待处理客户</Empty>
      ) : (
        items.map((c) => (
          <div className="taskrow" key={c.id}>
            <button onClick={() => p.openCustomer(c.id)}>
              <Mark name={c.name} size={34} />
              <span className="tasktext">
                <b>{c.name}</b>
                <small>{c.next || c.history[0]?.text || '尚未设置下一步'}</small>
              </span>
              <span className="taskstatus">
                <Status value={c.status} />
              </span>
              <span className={'whendue' + (c.due && c.due < p.today ? ' late' : '')}>
                {dueLabel(c, p.today)}
              </span>
              <Avatar name={c.owner} size={26} />
              {!full && <ChevronRight className="taskarrow" size={15} />}
            </button>
            {full && (
              <button className="btn" onClick={() => (p.readOnly ? p.openCustomer(c.id) : p.follow(c.id))}>
                {p.readOnly ? '查看' : '跟进'}
              </button>
            )}
          </div>
        ))
      )}
    </div>
  );
}
function Agenda(p: Actions) {
  const items = p.meetings
    .filter((m) => dayKey(new Date(m.start)) === p.today && m.status !== '已取消')
    .sort((a, b) => a.start.localeCompare(b.start));
  return (
    <div className="sheet agenda">
      <div className="sheet-head">
        <h2>
          今日会议 <em>{items.length}</em>
        </h2>
        <button className="textlink" onClick={() => p.go(4)}>
          日历 <ArrowRight size={14} />
        </button>
      </div>
      {items.length ? (
        items.map((m) => {
          const c = p.customers.find((c) => c.id === m.customerId),
            Icon = m.mode.includes('电话') ? Phone : m.mode.includes('现场') ? MapPin : Video;
          return (
            <button key={m.id} className="agendarow" onClick={() => p.editMeeting(m.id)}>
              <span className="at">
                {clock(m.start)}
                <small>{m.minutes ? m.minutes + ' 分钟' : '北京'}</small>
              </span>
              <span
                className="tasktext"
                style={{
                  borderColor:
                    m.status === '邀约中' ? colors[3] : m.status === '已完成' ? '#bdc6d8' : colors[0],
                }}
              >
                <b>{m.title}</b>
                <small>
                  {c?.name} · {m.status}
                </small>
              </span>
              <Icon size={16} />
            </button>
          );
        })
      ) : (
        <Empty>今天没有会议</Empty>
      )}
    </div>
  );
}
export function Workbench(p: Actions) {
  const [tab, setTab] = useState('优先处理');
  const items = queue(p.customers, p.today);
  const tabs = ['优先处理', '待我方回复', '今日跟进', '逾期未跟进', '待首次联系'];
  if (items.some((c) => c.status === '退信待核实')) tabs.push('退信待核实');
  const rows = (t: string) => (t === tabs[0] ? items : items.filter((c) => group(c, t, p.today)));
  const recent = p.customers
    .flatMap((c) => c.history.slice(0, 4).map((l) => ({ ...l, c })))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 5);
  return (
    <div className="overview workspace">
      <section className="sheet">
        <div className="sheet-head">
          <h2>
            <CheckCheck size={18} /> 跟进任务
          </h2>
          <button className="textlink" onClick={() => p.go(2)}>
            全部客户 <ArrowRight size={14} />
          </button>
        </div>
        <div className="tasktabs">
          {tabs.map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {t} {rows(t).length}
            </button>
          ))}
        </div>
        <Tasks p={p} items={rows(tab)} full />
      </section>
      <aside>
        <Agenda {...p} />
        <div className="sheet recent">
          <div className="sheet-head">
            <h2>
              <Clock3 size={16} /> 最近动态
            </h2>
          </div>
          {recent.length ? (
            recent.map(({ c, at, kind, text }, i) => (
              <button key={i} onClick={() => p.openCustomer(c.id)}>
                <b>{c.name}</b>
                <time>
                  {dateLabel(dayKey(new Date(at)))} {clock(at)}
                </time>
                <small>
                  {kind} · {text}
                </small>
              </button>
            ))
          ) : (
            <Empty>暂无动态</Empty>
          )}
        </div>
      </aside>
    </div>
  );
}
export default function Overview(p: Actions & { days: number }) {
  const { days, today, customers, deals, meetings, readOnly } = p;
  const [stat, setStat] = useState<number | null>(null);
  const [selected, setSelected] = useState('USD');
  const available = currencies.filter((code) => deals.some((d) => currencyOf(d) === code));
  const currency = available.includes(selected) ? selected : available[0] || 'USD';
  const start = shift(today, 1 - days);
  const crmName = (id: string) => customers.find((c) => c.id === id)?.name || '';
  const titles = [
    readOnly ? '新增 / 核验客户' : '新增客户',
    readOnly ? '客户回信' : '新增商机',
    '会议场次',
    readOnly ? '销售回信' : '赢单金额 · ' + currency,
  ];
  const open = (id: string) => {
    setStat(null);
    p.openCustomer(id);
  };
  const details = () => {
    if (stat === null) return [];
    const rows =
      stat === 0
        ? customers.map((c) => ({
            day: c.created,
            title: c.name,
            info: [c.country, c.product, c.source].join(' · '),
            action: () => open(c.id),
          }))
        : stat === 2
          ? meetings
              .filter((m) => !['已取消', '未出席'].includes(m.status))
              .map((m) => ({
                day: dayKey(new Date(m.start)),
                title: m.title,
                info: crmName(m.customerId) + ' · ' + clock(m.start) + ' · ' + m.status,
                action: () => {
                  setStat(null);
                  p.editMeeting(m.id);
                },
              }))
          : readOnly
            ? customers.flatMap((c) =>
                c.history
                  .filter((l) =>
                    stat === 1 ? ['收到回信', '历史回信'].includes(l.kind) : l.kind === '销售已回信',
                  )
                  .map((l) => ({
                    day: dayKey(new Date(l.at)),
                    title: c.name,
                    info: l.text,
                    action: () => open(c.id),
                  })),
              )
            : deals
                .filter((d) => stat === 1 || (d.stage === '已赢单' && currencyOf(d) === currency))
                .map((d) => ({
                  day: stat === 1 ? d.created : d.closeDate,
                  title: d.title,
                  info: [crmName(d.customerId), d.stage, money(d)].join(' · '),
                  action: () => {
                    setStat(null);
                    p.editDeal(d.id);
                  },
                }));
    return rows.filter((r) => r.day >= start && r.day <= today).sort((a, b) => b.day.localeCompare(a.day));
  };
  const a = customers.map((c) => count(c.created)),
    b = deals.map((d) => count(d.created)),
    m = meetings
      .filter((m) => !['已取消', '未出席'].includes(m.status))
      .map((m) => count(dayKey(new Date(m.start))));
  const reply = customers.flatMap((c) =>
    c.history
      .filter((l) => ['收到回信', '历史回信'].includes(l.kind))
      .map((l) => count(dayKey(new Date(l.at)))),
  );
  const sent = customers.flatMap((c) =>
    c.history.filter((l) => l.kind === '销售已回信').map((l) => count(dayKey(new Date(l.at)))),
  );
  const won = deals
    .filter((d) => d.stage === '已赢单' && currencyOf(d) === currency)
    .map((d) => ({ day: d.closeDate, value: d.value }));
  const tasks = queue(customers, today);
  return (
    <>
      {stat !== null && (
        <Modal title={titles[stat] + ' · ' + details().length + ' 条'} close={() => setStat(null)}>
          <div className="chooser searchbox">
            <p>
              {start} 至 {today} · 北京时间
            </p>
            {details().map((r, i) => (
              <button key={i} onClick={r.action}>
                <time>{dateLabel(r.day)}</time>
                <span>
                  <b>{r.title}</b>
                  {r.info}
                </span>
                <ChevronRight />
              </button>
            ))}
            {!details().length && <Empty>本期暂无记录</Empty>}
          </div>
        </Modal>
      )}
      {!readOnly && available.length > 1 && (
        <div className="amount-switch" role="group" aria-label="金额统计币种">
          <span>赢单及在谈金额按原币统计</span>
          {available.map((code) => (
            <button key={code} aria-pressed={currency === code} onClick={() => setSelected(code)}>
              {code}
            </button>
          ))}
        </div>
      )}
      <div className="metrics">
        <Metric
          days={days}
          today={today}
          name={readOnly ? '新增 / 核验客户' : '新增客户'}
          icon={UsersRound}
          n={0}
          events={a}
          onClick={() => setStat(0)}
        />
        <Metric
          days={days}
          today={today}
          name={readOnly ? '客户回信' : '新增商机'}
          icon={Crosshair}
          n={1}
          events={readOnly ? reply : b}
          onClick={() => setStat(1)}
        />
        <Metric
          days={days}
          today={today}
          name="会议场次"
          icon={CalendarDays}
          n={2}
          events={m}
          onClick={() => setStat(2)}
        />
        <Metric
          days={days}
          today={today}
          name={titles[3]}
          icon={Trophy}
          n={3}
          events={readOnly ? sent : won}
          currency={readOnly ? undefined : currency}
          onClick={() => setStat(3)}
        />
      </div>
      <div className="overview">
        <Trend a={a} b={readOnly ? m : b} today={today} days={days} readOnly={readOnly} />
        <Breakdown {...p} currency={currency} />
        <div className="sheet priorities">
          <div className="sheet-head">
            <h2>
              优先跟进 <em>{tasks.length}</em>
            </h2>
            <button className="textlink" onClick={() => p.go(1)}>
              查看全部 <ArrowRight size={14} />
            </button>
          </div>
          <Tasks p={p} items={tasks.slice(0, 5)} />
        </div>
        <Agenda {...p} />
      </div>
    </>
  );
}
