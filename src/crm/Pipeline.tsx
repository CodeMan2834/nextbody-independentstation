import { useRef, useState, useEffect, type CSSProperties, type DragEvent } from 'react';
import {
  ArrowLeftRight,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  Columns3,
  List,
  Plus,
  Search,
  SearchX,
  Trophy,
  X,
} from 'lucide-react';
import { dateLabel, shift, stages, type Customer, type Deal, type Props, type Stage } from './model';
import { Avatar, Mark } from './Shared';
import { currencyOf, formatMoney, money, totalsByCurrency } from './Commercial';
import './pipeline.css';

const stageColors: Record<Stage, string> = {
  需求确认: '#407bec',
  演示试用: '#7860da',
  商务洽谈: '#da8728',
  已赢单: '#13966c',
  已失单: '#8491a7',
};
const color = (stage: Stage) => ({ '--pipe-color': stageColors[stage] }) as CSSProperties;
const isOpen = (d: Deal) => d.stage !== '已赢单' && d.stage !== '已失单';
function Amounts({ rows }: { rows: Deal[] }) {
  const totals = totalsByCurrency(rows);
  if (!totals.length) return <>{rows.length ? '待估' : '—'}</>;
  if (totals.length === 1) return <>{formatMoney(totals[0].amount, totals[0].code)}</>;
  return (
    <span className="pipe-subtotals">
      {totals.map(({ amount, code }) => (
        <span key={code}>
          {formatMoney(amount, code)} <small>{code}</small>
        </span>
      ))}
    </span>
  );
}
const unique = (items: string[]) => Array.from(new Set(items.filter(Boolean))).sort();
const dueDate = (c?: Customer) => c?.due?.slice(0, 10) || '';
const dragType = 'application/x-nexbody-deal';

function Filter({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: string;
  options: string[];
  change: (value: string) => void;
}) {
  return (
    <label className="pipe-filter" data-filtered={!!value}>
      <select aria-label={label} value={value} onChange={(e) => change(e.currentTarget.value)}>
        <option value="">{label}</option>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
      <ChevronDown size={14} aria-hidden />
    </label>
  );
}

export default function Pipeline({
  deals,
  customers,
  today,
  readOnly,
  moveDeal,
  editDeal,
  openCustomer,
  initialProduct = '',
}: Props & { initialProduct?: string }) {
  const [list, setList] = useState(false);
  const [query, setQuery] = useState('');
  const [owner, setOwner] = useState('');
  const [initialName, initialCurrency = ''] = initialProduct.split('|');
  const [product, setProduct] = useState(initialName);
  const [currency, setCurrency] = useState(initialCurrency);
  const available = unique([...deals.map(currencyOf), currency]);
  const [scope, setScope] = useState(initialProduct ? '进行中' : '');
  const [drag, setDrag] = useState('');
  const [target, setTarget] = useState<Stage>();
  const [edges, setEdges] = useState({ left: false, right: false });
  const board = useRef<HTMLDivElement>(null);
  const byCustomer = new Map(customers.map((c) => [c.id, c]));
  const customer = (d: Deal) => byCustomer.get(d.customerId);
  const overdue = (d: Deal) => isOpen(d) && !!dueDate(customer(d)) && dueDate(customer(d)) < today;
  const expiring = (d: Deal) =>
    isOpen(d) && !!d.validUntil && d.validUntil >= today && d.validUntil <= shift(today, 7);
  const expired = (d: Deal) => isOpen(d) && !!d.validUntil && d.validUntil < today;
  const scopes: Record<string, (d: Deal) => boolean> = {
    进行中: isOpen,
    本月预计成交: (d) => isOpen(d) && d.value > 0 && d.closeDate.startsWith(today.slice(0, 7)),
    待补金额或日期: (d) => isOpen(d) && (!d.closeDate || !d.value),
    今日跟进: (d) => isOpen(d) && dueDate(customer(d)) === today,
    跟进逾期: overdue,
    报价即将到期: expiring,
    报价已到期: expired,
    未排期: (d) => isOpen(d) && !dueDate(customer(d)),
    已赢单: (d) => d.stage === '已赢单',
    已失单: (d) => d.stage === '已失单',
  };
  const keyword = query.trim().toLowerCase();
  const filtered = !!(keyword || product || owner || scope || currency);
  const rows = deals.filter((d) => {
    const c = customer(d);
    return (
      (!owner || c?.owner === owner) &&
      (!currency || currencyOf(d) === currency) &&
      (!product || d.product === product) &&
      (!scope || scopes[scope](d)) &&
      (!keyword ||
        [
          d.title,
          d.product,
          d.quoteVersion,
          d.competitor,
          d.reason,
          c?.name,
          c?.country,
          c?.contact,
          c?.contacts?.map((v) => v.name),
        ]
          .join(' ')
          .toLowerCase()
          .includes(keyword))
    );
  });
  const active = rows.filter(isOpen);
  const unpriced = active.filter((d) => !d.value).length;
  const won = rows.filter(scopes.已赢单);
  const closed = rows.length - active.length;
  const rate = closed ? Math.round((won.length / closed) * 100) : 0;
  const hasBoard = !list && (!filtered || !!rows.length);
  const firstMatch = filtered ? stages.findIndex((s) => rows.some((d) => d.stage === s)) : 0;
  const reset = () => {
    setQuery('');
    setProduct('');
    setCurrency('');
    setOwner('');
    setScope('');
  };

  useEffect(() => {
    const el = board.current;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth + 1 < el.scrollWidth;
      setEdges((prev) => (left === prev.left && right === prev.right ? prev : { left, right }));
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener('scroll', update);
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', update);
    };
  }, [hasBoard]);

  useEffect(() => {
    const el = board.current;
    if (!el || firstMatch < 0) return;
    // A filtered match can be several stages beyond the visible part of the board.
    el.scrollLeft =
      el.children[firstMatch].getBoundingClientRect().left - el.children[0].getBoundingClientRect().left;
  }, [hasBoard, firstMatch]);

  const slide = (direction: number) => {
    const el = board.current;
    if (!el) return;
    const stride = el.children[1].getBoundingClientRect().left - el.children[0].getBoundingClientRect().left;
    el.scrollBy({ left: direction * stride, behavior: 'smooth' });
  };
  function changeStage(deal: Deal, next: Stage) {
    if (readOnly || deal.stage === next) return;
    if (
      next.startsWith('已') ||
      !isOpen(deal) ||
      (next === '商务洽谈' && (!deal.closeDate || !(deal.value > 0)))
    )
      editDeal(deal.id, deal.customerId, next);
    else moveDeal(deal.id, next);
  }
  function stopDrag() {
    setDrag('');
    setTarget(undefined);
  }
  function dragOver(e: DragEvent, stage: Stage) {
    if (!drag || readOnly || !e.dataTransfer.types.includes(dragType)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setTarget(stage);
    const el = board.current;
    if (!el) return;
    const { left, right } = el.getBoundingClientRect();
    if (e.clientX < left + 48) el.scrollLeft -= 36;
    if (e.clientX > right - 48) el.scrollLeft += 36;
  }
  function drop(e: DragEvent, stage: Stage) {
    if (!drag || readOnly) return;
    e.preventDefault();
    const d = rows.find((row) => row.id === drag && row.id === e.dataTransfer.getData(dragType));
    stopDrag();
    if (d) changeStage(d, stage);
  }
  function stageControl(d: Deal) {
    if (readOnly && !list) return null;
    const label = '调整商机阶段 · ' + d.title;
    return (
      <label className="pipe-stage" style={color(d.stage)} title={readOnly ? d.stage : label}>
        {list ? (
          <>
            <i className="pipe-dot" />
            {d.stage}
            {!readOnly && <ChevronDown size={13} />}
          </>
        ) : (
          <ArrowLeftRight size={15} />
        )}
        {!readOnly && (
          <select
            aria-label={label}
            value={d.stage}
            onChange={(e) => changeStage(d, e.currentTarget.value as Stage)}
          >
            {stages.map((stage) => (
              <option key={stage}>{stage}</option>
            ))}
          </select>
        )}
      </label>
    );
  }
  function followUp(d: Deal) {
    if (!isOpen(d)) return <span className="pipe-done">{d.stage === '已赢单' ? '已赢单' : '已失单'}</span>;
    const c = customer(d);
    if (c?.status === '已停联') return <span className="pipe-done">已停联</span>;
    const due = dueDate(c);
    const when = !due ? '未排期' : due === today ? '今天' : dateLabel(due);
    return (
      <div className="pipe-action" title={['客户下一步', due, c?.next].filter(Boolean).join(' · ')}>
        <span className="pipe-date" data-due={overdue(d) ? 'late' : due === today ? 'today' : ''}>
          <CalendarClock size={13} />
          {when}
          {overdue(d) && ' 逾期'}
        </span>
        <span className="pipe-truncate">{c?.next || '待安排跟进'}</span>
      </div>
    );
  }
  function quote(d: Deal) {
    const extra = isOpen(d)
      ? [
          d.probability != null && '成交 ' + d.probability + '%',
          d.quoteVersion && '报价 ' + d.quoteVersion,
          d.validUntil && (expired(d) ? '报价已到期' : '有效至 ' + dateLabel(d.validUntil)),
        ]
          .filter(Boolean)
          .join(' · ')
      : d.reason;
    if (!extra) return null;
    return (
      <span title={extra} className={'pipe-quote' + (expired(d) ? ' late' : expiring(d) ? ' expiring' : '')}>
        {extra}
      </span>
    );
  }
  function company(c?: Customer) {
    if (!c) return <span className="pipe-done">未关联客户</span>;
    return (
      <button type="button" className="pipe-company" onClick={() => openCustomer(c.id)} title={c.name}>
        <Mark name={c.name} size={30} />
        <span className="pipe-truncate">
          <b>{c.name}</b>
          <small>{c.country}</small>
        </span>
      </button>
    );
  }
  function closeDate(d: Deal) {
    if (!isOpen(d)) return list ? '—' : null;
    return (
      <span className="pipe-close" title={'预计成交日 · ' + (d.closeDate || '未指定')}>
        <CalendarDays size={13} />
        {!d.closeDate ? '日期待定' : list ? d.closeDate : dateLabel(d.closeDate) + ' 预计成交'}
      </span>
    );
  }
  const noResults = (
    <div className="pipe-none">
      <SearchX size={30} strokeWidth={1.6} />
      <strong>{filtered ? '未找到匹配的商机' : '还没有商机'}</strong>
      {filtered ? (
        <button type="button" className="btn" onClick={reset}>
          清空筛选
        </button>
      ) : (
        !readOnly && (
          <button type="button" className="btn" onClick={() => editDeal()}>
            新建商机
          </button>
        )
      )}
    </div>
  );
  const title = (d: Deal) => (
    <button type="button" className="pipe-title" title={d.title} onClick={() => editDeal(d.id)}>
      {d.title}
    </button>
  );

  return (
    <div className="pipe">
      <section className="pipe-summary" aria-label="当前筛选结果统计">
        <div>
          <span className="pipe-glyph">
            <CircleDollarSign size={20} />
          </span>
          <span>
            进行中金额 · {active.length} 笔{unpriced > 0 && <small>（{unpriced} 笔待估）</small>}
            <strong>
              <Amounts rows={active} />
            </strong>
          </span>
        </div>
        <div>
          <span className="pipe-glyph">
            <Trophy size={19} />
          </span>
          <span>
            赢单金额 · {won.length} 笔
            <strong>
              <Amounts rows={won} />
            </strong>
          </span>
        </div>
        <div title="赢单率 = 已赢单数 ÷ 已结束商机数">
          <span
            className="pipe-ring"
            style={{ backgroundImage: 'conic-gradient(var(--accent) ' + rate + '%, var(--soft) 0)' }}
          />
          <span>
            赢单率 · 已结束 {closed} 笔<strong>{closed ? rate + '%' : '—'}</strong>
          </span>
        </div>
        <div>
          <span className="pipe-glyph">
            <Clock3 size={19} />
          </span>
          <span>
            跟进逾期
            <strong>
              {active.filter(overdue).length} <small>笔</small>
            </strong>
          </span>
        </div>
      </section>
      <div className="pipe-tools">
        <label className="pipe-search">
          <Search size={16} />
          <input
            type="search"
            placeholder="搜索商机、客户或联系人"
            aria-label="搜索商机、客户或联系人"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
        </label>
        <Filter label="全部商机" options={Object.keys(scopes)} value={scope} change={setScope} />
        {(available.length > 1 || currency) && (
          <Filter label="全部币种" options={available} value={currency} change={setCurrency} />
        )}
        <Filter
          label="全部产品"
          options={unique([...deals.map((d) => d.product), product])}
          value={product}
          change={setProduct}
        />
        <Filter
          label="负责人"
          options={unique(deals.map((d) => customer(d)?.owner || ''))}
          value={owner}
          change={setOwner}
        />
        {filtered && (
          <button type="button" className="pipe-reset" onClick={reset} title="清空筛选" aria-label="清空筛选">
            <X size={16} />
          </button>
        )}
        <div className="pipe-views">
          {hasBoard && (edges.left || edges.right) && (
            <div className="pipe-arrows">
              <button
                type="button"
                disabled={!edges.left}
                onClick={() => slide(-1)}
                aria-label="向左滚动看板"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                disabled={!edges.right}
                onClick={() => slide(1)}
                aria-label="向右滚动看板"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
          <div className="pipe-mode">
            <button
              type="button"
              onClick={() => setList(false)}
              aria-pressed={!list}
              aria-label="看板"
              title="看板"
            >
              <Columns3 size={16} />
              <span>看板</span>
            </button>
            <button
              type="button"
              onClick={() => setList(true)}
              aria-pressed={list}
              aria-label="列表"
              title="列表"
            >
              <List size={17} />
              <span>列表</span>
            </button>
          </div>
        </div>
      </div>
      {hasBoard ? (
        <div
          className="pipe-board"
          ref={board}
          data-drag={!!drag}
          role="region"
          aria-label="商机阶段看板"
          tabIndex={0}
        >
          {stages.map((stage) => {
            const dealsHere = rows.filter((d) => d.stage === stage);
            return (
              <section
                className="pipe-lane"
                key={stage}
                style={color(stage)}
                aria-label={stage}
                data-target={target === stage}
                onDragOver={(e) => dragOver(e, stage)}
                onDrop={(e) => drop(e, stage)}
              >
                <div className="pipe-heading">
                  <div>
                    <i className="pipe-dot" />
                    <strong>{stage}</strong>
                    <span>{dealsHere.length}</span>
                    {!readOnly && (
                      <button
                        type="button"
                        title={'新建商机 · ' + stage}
                        aria-label={'新建商机 · ' + stage}
                        onClick={() => editDeal(undefined, undefined, stage)}
                      >
                        <Plus size={17} />
                      </button>
                    )}
                  </div>
                  <b>
                    <Amounts rows={dealsHere} />
                  </b>
                </div>
                {dealsHere.map((d) => {
                  const c = customer(d);
                  return (
                    <article
                      key={d.id}
                      className="pipe-card"
                      data-moving={d.id === drag}
                      draggable={!readOnly}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData(dragType, d.id);
                        setDrag(d.id);
                      }}
                      onDragEnd={stopDrag}
                    >
                      <div className="pipe-row">
                        {company(c)}
                        {stageControl(d)}
                      </div>
                      {title(d)}
                      <div className="pipe-row">
                        <strong className="pipe-total">{money(d)}</strong>
                        <span className="pipe-product">
                          {d.product}
                          {d.quantity && ' × ' + d.quantity}
                        </span>
                      </div>
                      {quote(d)}
                      <div className="pipe-line">
                        {followUp(d)}
                        <div className="pipe-row">
                          {closeDate(d)}
                          {c?.owner && (
                            <span className="pipe-owner" title={c.owner}>
                              <Avatar name={c.owner} size={22} />
                            </span>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
                {!dealsHere.length && <div className="pipe-empty">{drag ? '移至' + stage : '暂无商机'}</div>}
              </section>
            );
          })}
        </div>
      ) : !rows.length ? (
        noResults
      ) : (
        <div className="pipe-table" role="region" aria-label="商机列表" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {['商机名称', '客户', '阶段', '总额', '预计成交日', '下一步跟进', '负责人'].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => {
                const c = customer(d);
                return (
                  <tr key={d.id}>
                    <td>
                      {title(d)}
                      <small>
                        {d.product}
                        {d.quantity && ' × ' + d.quantity}
                      </small>
                      {quote(d)}
                    </td>
                    <td>{company(c)}</td>
                    <td>{stageControl(d)}</td>
                    <td>
                      {money(d)}
                      <small>{currencyOf(d)}</small>
                    </td>
                    <td>{closeDate(d)}</td>
                    <td>{followUp(d)}</td>
                    <td>
                      {c?.owner ? (
                        <span className="pipe-owner">
                          <Avatar name={c.owner} size={24} />
                          {c.owner}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
