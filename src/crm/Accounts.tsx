import { useEffect, useState, useRef } from 'react';
import {
  ArrowDownUp,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MessageSquarePlus,
  Search,
  SearchX,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { type Customer, type Props, dayKey, shift } from './model';
import { grades, intents, productList } from './customer';
import { Avatar, Mark, Status, dueLabel, filters, group, matches } from './Shared';
import './accounts.css';
import { evaluateCycle } from '../lib/crm/cycle.mjs';
const relatedProducts = (c: Customer) => [
  ...new Set([...productList(c), ...(c.promotedProduct ? [c.promotedProduct] : [])]),
];

type AccountProps = Props & {
  filter: string;
  setFilter: (s: string) => void;
  follow: (id: string) => void;
};
const base = {
  query: '',
  owner: '',
  country: '',
  source: '',
  product: '',
  grade: '',
  intent: '',
  tag: '',
  field: '建档时间',
  from: '',
  to: '',
};
const visibleTabs = filters.slice(0, 5);
const more = filters.slice(5);
const options = (values: string[]) =>
  Array.from(new Set(values.filter(Boolean))).sort((a, b) => a.localeCompare(b, 'zh'));
const latest = (c: Customer) => c.history[0]?.at || '';
const activeDue = (c: Customer) => (c.status === '已停联' ? '' : c.due);
const dateSort = (a: string, b: string) => (a || '9999').localeCompare(b || '9999');
const sortBy: Record<string, (a: Customer, b: Customer) => number> = {
  跟进日期升序: (a, b) => dateSort(activeDue(a), activeDue(b)),
  建档时间最新: (a, b) => b.created.localeCompare(a.created),
  最近有动态: (a, b) => (Date.parse(latest(b)) || 0) - (Date.parse(latest(a)) || 0),
  客户名称升序: (a, b) => a.name.localeCompare(b.name, 'zh'),
  客户等级优先: (a, b) => grades.indexOf(a.grade || '未评级') - grades.indexOf(b.grade || '未评级'),
};
function Select({
  value,
  name,
  choices,
  change,
}: {
  value: string;
  name: string;
  choices: string[];
  change: (v: string) => void;
}) {
  return (
    <label className="acct-select" data-active={!!value}>
      <select value={value} aria-label={name} onChange={(e) => change(e.currentTarget.value)}>
        <option value="">{name}</option>
        {choices.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      <ChevronDown size={14} />
    </label>
  );
}

export default function Accounts({
  customers,
  filter,
  setFilter,
  openCustomer,
  follow,
  readOnly,
  rules,
  deals,
  tasks,
  meetings,
  today,
}: AccountProps) {
  const [criteria, setCriteria] = useState(base);
  const [sort, setSort] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [perPage, setPerPage] = useState(10);
  const [page, setPage] = useState(1);
  const top = useRef<HTMLElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const tab = filters.includes(filter) ? filter : filters[0];
  useEffect(() => {
    const row = tabs.current;
    const selected = row?.querySelector('[aria-pressed="true"],[data-active="true"]');
    if (!row || !selected) return;
    const { left, right } = selected.getBoundingClientRect();
    const bounds = row.getBoundingClientRect();
    if (left < bounds.left) row.scrollLeft += left - bounds.left - 14;
    if (right > bounds.right) row.scrollLeft += right - bounds.right + 14;
  }, [tab]);
  const { query, country, owner, source, product, field, from, to, grade, intent, tag } = criteria;
  const update = (change: Partial<typeof base>) => {
    setCriteria((prev) => ({ ...prev, ...change }));
    setPage(1);
  };
  const changeTab = (s: string) => {
    setFilter(s);
    setPage(1);
  };
  const reset = () => {
    update(base);
    changeTab(filters[0]);
  };
  const advancedCount = [source, grade, intent, tag, from || to].filter(Boolean).length;
  const hasFilter = !!(query || country || owner || product || advancedCount);
  const invalidDates = !!(from && to && from > to);
  const matchesCriteria = customers.filter((c) => {
    if (
      (country && c.country !== country) ||
      (product && !relatedProducts(c).includes(product)) ||
      (grade && (c.grade || '未评级') !== grade) ||
      (intent && (c.intent || '未知') !== intent) ||
      (tag && !c.tags?.includes(tag)) ||
      (source && c.source !== source)
    )
      return false;
    if (owner && (c.owner || '未分配') !== owner) return false;
    if (query && !matches(c, query) && !c.phone.includes(query.trim())) return false;
    if (!from && !to) return true;
    const day =
      field === '下次跟进'
        ? activeDue(c)
        : field === '最近动态'
          ? latest(c) && dayKey(new Date(latest(c)))
          : c.created;
    return !!day && (!from || day >= from) && (!to || day <= to);
  });
  const review = new Set(
    customers
      .filter(
        (c) =>
          c.owner && ['review', 'auto'].includes(evaluateCycle(c, { deals, meetings, tasks }, rules).stage),
      )
      .map((c) => c.id),
  );
  const inTab = (c: Customer, s: string) => (s === '待回收' ? review.has(c.id) : group(c, s, today));
  const results = matchesCriteria.filter((c) => inTab(c, tab));
  if (sort) results.sort(sortBy[sort]);
  const count = (s: string) => matchesCriteria.filter((c) => inTab(c, s)).length;
  const pages = Math.max(1, Math.ceil(results.length / perPage));
  const current = Math.min(pages, page);
  const start = (current - 1) * perPage;
  const rows = results.slice(start, start + perPage);
  const goPage = (p: number) => {
    setPage(p);
    top.current?.scrollIntoView({ block: 'start' });
  };

  return (
    <section ref={top} className="acct" aria-label="客户管理">
      <div className="acct-tabs" aria-label="客户分组" role="group" ref={tabs}>
        {visibleTabs.map((s) => (
          <button key={s} type="button" aria-pressed={tab === s} onClick={() => changeTab(s)}>
            {s}
            <span>{count(s)}</span>
          </button>
        ))}
        {!readOnly && (
          <button aria-pressed={tab === '待回收'} onClick={() => changeTab('待回收')}>
            待回收<span>{count('待回收')}</span>
          </button>
        )}
        <label className="acct-more" data-active={tab !== '待回收' && more.includes(tab)}>
          <span>{tab !== '待回收' && more.includes(tab) ? tab + ' ' + results.length : '更多视图'}</span>
          <ChevronDown size={14} />
          <select aria-label="更多客户视图" value={tab} onChange={(e) => changeTab(e.currentTarget.value)}>
            {filters.map((s) => (
              <option key={s} value={s}>
                {s} ({count(s)})
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="acct-tools">
        <label className="acct-search">
          <Search size={16} />
          <input
            type="search"
            placeholder="搜索客户、联系人、邮箱或标签"
            aria-label="搜索客户、联系人、邮箱或电话"
            value={query}
            onChange={(e) => update({ query: e.currentTarget.value })}
          />
        </label>
        <Select
          name="负责人"
          value={owner}
          choices={options(customers.map((c) => c.owner || '未分配'))}
          change={(owner) => update({ owner })}
        />
        <Select
          name="国家/地区"
          value={country}
          choices={options(customers.map((c) => c.country))}
          change={(country) => update({ country })}
        />
        <Select
          name="产品"
          value={product}
          choices={options(customers.flatMap(relatedProducts))}
          change={(product) => update({ product })}
        />
        <button
          type="button"
          className="acct-control"
          onClick={() => setAdvanced(!advanced)}
          aria-expanded={advanced}
          data-active={advanced || advancedCount > 0}
        >
          <SlidersHorizontal size={15} />
          筛选{advancedCount > 0 && ' (' + advancedCount + ')'}
        </button>
        {hasFilter && (
          <button
            type="button"
            className="acct-clear"
            title="清空筛选条件"
            aria-label="清空筛选条件"
            onClick={() => update(base)}
          >
            <X size={16} />
          </button>
        )}
        <label className="acct-sort acct-control" data-active={!!sort}>
          <ArrowDownUp size={15} />
          {sort || '排序'}
          <ChevronDown size={14} />
          <select
            value={sort}
            aria-label="客户排序"
            onChange={(e) => {
              setSort(e.currentTarget.value);
              setPage(1);
            }}
          >
            <option value="">默认排序</option>
            {Object.keys(sortBy).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      {advanced && (
        <div className="acct-advanced">
          <Select name="客户等级" value={grade} choices={grades} change={(grade) => update({ grade })} />
          <Select name="客户意向" value={intent} choices={intents} change={(intent) => update({ intent })} />
          <Select
            name="标签"
            value={tag}
            choices={options(customers.flatMap((c) => c.tags || []))}
            change={(tag) => update({ tag })}
          />
          <Select
            name="来源渠道"
            value={source}
            choices={options(customers.map((c) => c.source))}
            change={(source) => update({ source })}
          />
          <label className="acct-select">
            <select
              aria-label="筛选日期类型"
              value={field}
              onChange={(e) => update({ field: e.currentTarget.value })}
            >
              <option>建档时间</option>
              <option>最近动态</option>
              <option>下次跟进</option>
            </select>
            <ChevronDown size={14} />
          </label>
          <div className="acct-dates">
            <input
              type="date"
              aria-label="开始日期"
              max={to}
              value={from}
              onChange={(e) => update({ from: e.currentTarget.value })}
            />
            <span>至</span>
            <input
              type="date"
              aria-label="结束日期"
              min={from}
              value={to}
              onChange={(e) => update({ to: e.currentTarget.value })}
            />
          </div>
          <button type="button" onClick={() => update({ from: shift(today, -6), to: today })}>
            近 7 天
          </button>
          <button type="button" onClick={() => update({ from: shift(today, -29), to: today })}>
            近 30 天
          </button>
          {(from || to) && (
            <button type="button" onClick={() => update({ from: '', to: '' })}>
              不限日期
            </button>
          )}
        </div>
      )}
      <table className="acct-table" aria-label={tab}>
        <thead>
          <tr>
            <th>客户名称 / 等级</th>
            <th>联系人</th>
            <th>相关产品 / 来源</th>
            <th>跟进状态 / 意向</th>
            <th>下一步跟进</th>
            <th>负责人</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const stopped = c.status === '已停联';
            const canFollow = !readOnly && !stopped;
            return (
              <tr key={c.id} onClick={() => openCustomer(c.id)}>
                <td>
                  <button
                    type="button"
                    className="acct-name"
                    title={c.name}
                    onClick={(e) => {
                      e.stopPropagation();
                      openCustomer(c.id);
                    }}
                  >
                    <Mark name={c.name} size={34} />
                    <span>
                      <b>{c.name}</b>
                      <small title={[c.country, c.city, c.type].filter(Boolean).join(' · ')}>
                        <strong className="acct-grade" data-grade={c.grade}>
                          {c.grade && c.grade !== '未评级' ? c.grade + ' 级' : '未评级'}
                        </strong>
                        {[c.country, c.type].filter(Boolean).join(' · ')}
                      </small>
                    </span>
                  </button>
                </td>
                <td title={[c.contact, c.email, c.phone].filter(Boolean).join(' · ')}>
                  <span>
                    {c.contact || c.email || c.phone || '—'}
                    {c.contacts && c.contacts.length > 1 && (
                      <em className="acct-extra">+{c.contacts.length - 1}</em>
                    )}
                  </span>
                  {c.contact && <small>{c.email || c.phone}</small>}
                </td>
                <td>
                  <span className="acct-product" title={relatedProducts(c).join(' / ')}>
                    {productList(c)[0] || (c.promotedProduct ? c.promotedProduct + ' · 推广' : '—')}
                    {productList(c).length > 1 && (
                      <em className="acct-extra">+{productList(c).length - 1}</em>
                    )}
                  </span>
                  <small>{c.source}</small>
                </td>
                <td>
                  {review.has(c.id) ? (
                    <span className="crm-status amber">待回收</span>
                  ) : (
                    <Status value={c.status} />
                  )}
                  {!stopped && (
                    <small className="acct-intent">
                      {c.intent && c.intent !== '未知' ? c.intent + '意向' : '意向未知'}
                    </small>
                  )}
                </td>
                <td title={stopped ? '已停联' : [c.due, c.next].filter(Boolean).join(' · ')}>
                  {stopped ? (
                    '—'
                  ) : (
                    <>
                      <span>
                        {c.status === '首封排队中'
                          ? '勿重复发信'
                          : c.status === '退信待核实'
                            ? '核对退信原因'
                            : c.next || (c.status === '暂缓' ? '暂缓联系' : '待安排跟进')}
                      </span>
                      <small
                        className="acct-due"
                        data-when={c.due === today ? 'today' : c.due && c.due < today ? 'late' : ''}
                      >
                        <CalendarClock size={12} />
                        {dueLabel(c, today)}
                      </small>
                    </>
                  )}
                </td>
                <td>
                  <span className="acct-owner" title={c.owner || '未分配'}>
                    <Avatar name={c.owner} size={24} />
                    <span>{c.owner || '未分配'}</span>
                  </span>
                </td>
                <td>
                  <button
                    type="button"
                    className="acct-follow"
                    aria-label={(canFollow ? '跟进 ' : '查看 ') + c.name}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (canFollow) follow(c.id);
                      else openCustomer(c.id);
                    }}
                  >
                    {canFollow ? (
                      <>
                        <MessageSquarePlus size={14} />
                        跟进
                      </>
                    ) : (
                      <>
                        详情
                        <ChevronRight size={14} />
                      </>
                    )}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!rows.length && (
        <div className="acct-empty">
          <SearchX size={30} strokeWidth={1.6} />
          <strong>
            {invalidDates
              ? '结束日期应晚于或等于开始日期'
              : customers.length
                ? '当前条件下没有匹配的客户'
                : '还没有客户'}
          </strong>
          {(hasFilter || tab !== filters[0]) && (
            <button type="button" className="btn" onClick={reset}>
              查看全部客户
            </button>
          )}
        </div>
      )}
      <div className="acct-footer">
        <span aria-live="polite">共 {results.length} 家客户</span>
        <label className="acct-select">
          <select
            value={perPage}
            aria-label="每页显示数量"
            onChange={(e) => {
              setPerPage(Number(e.currentTarget.value));
              setPage(1);
            }}
          >
            {[10, 20, 50].map((n) => (
              <option key={n} value={n}>
                {n} 条/页
              </option>
            ))}
          </select>
          <ChevronDown size={14} />
        </label>
        <div className="acct-pager">
          <button
            type="button"
            disabled={current === 1}
            onClick={() => goPage(current - 1)}
            aria-label="上一页"
          >
            <ChevronLeft size={16} />
          </button>
          <label className="acct-page">
            {current} / {pages}
            <select
              aria-label="跳转页码"
              value={current}
              onChange={(e) => goPage(Number(e.currentTarget.value))}
            >
              {Array.from({ length: pages }, (_, i) => (
                <option key={i} value={i + 1}>
                  第 {i + 1} 页
                </option>
              ))}
            </select>
            <ChevronDown size={13} />
          </label>
          <button
            type="button"
            disabled={current === pages}
            onClick={() => goPage(current + 1)}
            aria-label="下一页"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </section>
  );
}
