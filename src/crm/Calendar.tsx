import { useState } from 'react';
import {
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Globe2,
  List,
  Plus,
  ArrowUpRight,
} from 'lucide-react';
import { clock, dayKey, shift, type Meeting, type Props } from './model';
import './calendar.css';

const colours = {
  已确认: 'confirmed',
  邀约中: 'pending',
  已完成: 'done',
  未出席: 'absent',
  已取消: 'cancelled',
};
const statuses = Object.keys(colours) as Meeting['status'][];
const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
const weekday = (day: string) => (new Date(day).getUTCDay() + 6) % 7;
const dayLabel = (day: string) => `${+day.slice(5, 7)}月${+day.slice(8)}日 周${weekdays[weekday(day)]}`;

function localTime(meeting: Meeting, zone: string) {
  try {
    const time = new Date(meeting.start);
    const date = time.toLocaleDateString('sv-SE', { timeZone: zone });
    const beijing = dayKey(time);
    const offset = date === beijing ? '' : date < beijing ? '前一天 ' : '次日 ';
    return offset + clock(meeting.start, zone);
  } catch {
    return '时区待核对';
  }
}

function daysInView(month: string) {
  const first = month + '-01';
  const offset = weekday(first);
  const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
  return Array.from({ length: 7 * Math.ceil((offset + last) / 7) }, (_, i) => shift(first, i - offset));
}

export default function Calendar({ today, customers, meetings, readOnly, openCustomer, editMeeting }: Props) {
  const [selected, setSelected] = useState(today);
  const [list, setList] = useState(false);
  const [filter, setFilter] = useState<Meeting['status'] | null>(null);
  const month = selected.slice(0, 7);
  const customerById = new Map(customers.map((c) => [c.id, c]));
  const byDay = new Map<string, Meeting[]>();
  const counts = { 已确认: 0, 邀约中: 0, 已完成: 0, 未出席: 0, 已取消: 0 };
  for (const event of [...meetings].sort((a, b) => Date.parse(a.start) - Date.parse(b.start))) {
    const date = dayKey(new Date(event.start));
    if (date.startsWith(month)) counts[event.status]++;
    if (filter && event.status !== filter) continue;
    if (!byDay.has(date)) byDay.set(date, []);
    byDay.get(date)!.push(event);
  }
  const activeDays = [...byDay.keys()].filter((d) => d.startsWith(month));
  const focused = byDay.get(selected) ?? [];
  const nextDay = [...byDay].find(
    ([date, entries]) =>
      date > selected && entries.some((e) => e.status === '已确认' || e.status === '邀约中'),
  )?.[0];

  function goMonth(step: number) {
    const monthStart = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 1 + step, 1));
    const target = monthStart.toISOString().slice(0, 7);
    setSelected(
      today.startsWith(target)
        ? today
        : ([...byDay.keys()].find((d) => d.startsWith(target)) ?? target + '-01'),
    );
  }

  function newButton(day: string) {
    if (readOnly) return null;
    return (
      <button
        type="button"
        className="ncal-add"
        onClick={() => editMeeting(undefined, day)}
        aria-label={dayLabel(day) + '新建会议'}
        title="新建会议"
      >
        <Plus size={16} />
      </button>
    );
  }

  function detail(event: Meeting) {
    const customer = customerById.get(event.customerId);
    const end = new Date(Date.parse(event.start) + event.minutes * 60000);
    return (
      <article key={event.id} className="ncal-entry" data-status={colours[event.status]}>
        <button
          type="button"
          className="ncal-open"
          onClick={() => editMeeting(event.id)}
          title={readOnly ? '查看会议' : '查看或编辑会议'}
        >
          <span className="ncal-hours">
            <time dateTime={event.start}>{clock(event.start)}</time>
            {event.minutes > 0 && (
              <span>
                – {dayKey(end) !== dayKey(new Date(event.start)) && '次日 '}
                {clock(end.toISOString())}
              </span>
            )}
            <span className="ncal-badge">
              {event.status === '已完成' && <Check size={12} />}
              {event.status}
            </span>
          </span>
          <strong>
            {event.title}
            <ChevronRight size={15} />
          </strong>
          <span>
            {(event.minutes > 0 || event.mode) && (
              <span className="ncal-meta">
                <Clock3 size={14} />
                {[event.minutes > 0 && event.minutes + ' 分钟', event.mode].filter(Boolean).join(' · ')}
              </span>
            )}
            {customer?.zone && (
              <span className="ncal-meta">
                <Globe2 size={14} />
                {customer.country || '客户'}当地 {localTime(event, customer.zone)}
              </span>
            )}
            <span className="ncal-meta">
              {event.owner || customer?.owner || '待分配'}
              {!readOnly &&
                event.status === '已确认' &&
                (event.reminders?.length === 0
                  ? ' · 仅站内'
                  : ' · ' +
                    (event.reminders || [1440, 30])
                      .map((n) => (n === 1440 ? '提前 1 天' : '提前 ' + n + ' 分钟'))
                      .join(' / '))}
            </span>
          </span>
        </button>
        {readOnly && event.note && <p className="ncal-note">{event.note}</p>}
        {customer && (
          <button type="button" className="ncal-client" onClick={() => openCustomer(customer.id)}>
            {customer.name}
            <ArrowUpRight size={14} />
          </button>
        )}
      </article>
    );
  }

  return (
    <section className="ncal" aria-label="会议日历">
      <div className="ncal-toolbar">
        <div className="ncal-nav">
          <h2 aria-live="polite">
            {month.slice(0, 4)} 年 {+month.slice(5)} 月
          </h2>
          <button type="button" aria-label="上个月" onClick={() => goMonth(-1)}>
            <ChevronLeft size={17} />
          </button>
          <button type="button" aria-label="下个月" onClick={() => goMonth(1)}>
            <ChevronRight size={17} />
          </button>
          <button
            type="button"
            onClick={() => {
              setSelected(today);
              setList(false);
            }}
          >
            今天
          </button>
        </div>
        <span className="ncal-zone">
          <Globe2 size={14} />
          北京时间 UTC+8
        </span>
        <div className="ncal-switch" role="group" aria-label="显示方式">
          <button type="button" aria-pressed={!list} onClick={() => setList(false)}>
            <CalendarDays size={15} />
            月历
          </button>
          <button type="button" aria-pressed={list} onClick={() => setList(true)}>
            <List size={16} />
            列表
          </button>
        </div>
      </div>
      <div className="ncal-filters" role="group" aria-label="按本月会议状态筛选">
        <button type="button" aria-pressed={!filter} onClick={() => setFilter(null)}>
          全部
        </button>
        {statuses.map((status) => (
          <button
            type="button"
            key={status}
            data-status={colours[status]}
            aria-pressed={filter === status}
            onClick={() => setFilter(filter === status ? null : status)}
          >
            <i />
            {status} <span>{counts[status]}</span>
          </button>
        ))}
      </div>

      {list ? (
        <div className="ncal-agenda">
          {activeDays.map((day) => (
            <section key={day}>
              <div className="ncal-label">
                <button
                  type="button"
                  onClick={() => {
                    setSelected(day);
                    setList(false);
                  }}
                  title="在月历中查看"
                >
                  {dayLabel(day)}
                  {day === today && ' · 今天'}
                </button>
                {newButton(day)}
              </div>
              {byDay.get(day)?.map(detail)}
            </section>
          ))}
          {!activeDays.length && (
            <div className="ncal-empty">
              <CalendarDays size={28} />
              本月暂无{filter ?? ''}会议
            </div>
          )}
        </div>
      ) : (
        <div className="ncal-layout">
          <div className="ncal-matrix">
            {weekdays.map((day) => (
              <div key={day} className="ncal-week">
                周{day}
              </div>
            ))}
            {daysInView(month).map((day) => {
              const entries = byDay.get(day) ?? [];
              return (
                <div
                  key={day}
                  className="ncal-day"
                  data-selected={day === selected}
                  data-other={!day.startsWith(month)}
                >
                  <button
                    type="button"
                    className="ncal-pick"
                    onClick={() => setSelected(day)}
                    aria-current={day === today ? 'date' : undefined}
                    aria-pressed={day === selected}
                    aria-label={dayLabel(day) + '，' + entries.length + ' 场会议'}
                  >
                    <span>{+day.slice(8)}</span>
                  </button>
                  {newButton(day)}
                  <div className="ncal-events">
                    {entries.slice(0, 3).map((event) => (
                      <i key={event.id} aria-hidden="true" data-status={colours[event.status]} />
                    ))}
                    {entries.slice(0, 2).map((event) => {
                      const label = clock(event.start) + ' ' + event.title;
                      return (
                        <button
                          type="button"
                          className="ncal-tag"
                          key={event.id}
                          data-status={colours[event.status]}
                          title={label + ' · ' + event.status}
                          aria-label={label + ' · ' + event.status}
                          onClick={() => {
                            setSelected(day);
                            editMeeting(event.id);
                          }}
                        >
                          <b>{clock(event.start)}</b> {event.title}
                        </button>
                      );
                    })}
                    {entries.length > 2 && (
                      <button type="button" className="ncal-more" onClick={() => setSelected(day)}>
                        +{entries.length - 2} 场
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <aside className="ncal-focus">
            <div className="ncal-label">
              <h3>
                {dayLabel(selected)}
                {selected === today && <span>今天</span>}
              </h3>
              {newButton(selected)}
            </div>
            <div aria-live="polite">
              {focused.map(detail)}
              {!focused.length && (
                <div className="ncal-empty">
                  <CalendarDays size={28} />
                  当天暂无{filter ?? ''}会议
                  {nextDay && (
                    <button type="button" onClick={() => setSelected(nextDay)}>
                      下一场 · {nextDay.slice(0, 4) !== selected.slice(0, 4) && nextDay.slice(0, 4) + '年'}
                      {dayLabel(nextDay)}
                      <ChevronRight size={14} />
                    </button>
                  )}
                  {!readOnly && (
                    <button type="button" className="btn" onClick={() => editMeeting(undefined, selected)}>
                      <CalendarPlus size={15} />
                      安排会议
                    </button>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
