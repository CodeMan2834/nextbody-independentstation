import { useState } from 'react';
import { ArrowRight, Timer, Settings2, UsersRound, Inbox, MailCheck, Search, History } from 'lucide-react';
import { dayKey, clock, type Customer, type Data, type Props, type Rules } from './model';
import { Mark, Modal, Empty, matches } from './Shared';
import { evaluateCycle, defaults } from '../lib/crm/cycle.mjs';
import { publicStatus, releaseBlock, ranges } from '../lib/crm/pool.mjs';
import './pool.css';

export type PoolOp = { type: 'release' | 'assignPool' | 'rules'; id: string; value: string | Rules };
type Submit = (op: PoolOp) => Promise<boolean>;
function stamp(at?: string) {
  return at ? dayKey(new Date(at)) + ' ' + clock(at) : '—';
}
const fields: [keyof Rules, string, string][] = [
  ['limit', '连续未回复邮件数', '封'],
  ['gap', '两次发信最短间隔', '工作日'],
  ['wait', '最后一封后等待', '工作日'],
  ['grace', '销售复核期', '工作日'],
  ['cooldown', '公海冷却期', '自然日'],
];
function Settings({ rules, submit, close }: { rules: Rules; submit: Submit; close: () => void }) {
  const [draft, set] = useState(rules);
  const [confirmed, confirm] = useState(false);
  return (
    <Modal title="回收规则" close={close}>
      <form
        className="pool-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (confirmed && (await submit({ type: 'rules', id: 'recycle', value: draft }))) close();
        }}
      >
        <p>
          按客户所在市场的工作日计算。只计入邮箱已同步的实际外发，首封也计入。手工记录不计数。此处仅管理客户回收，不会发送邮件。
        </p>
        {fields.map(([key, title, unit]) => (
          <label className="rule-row" key={key}>
            <span>
              {title}
              <small>可设 {ranges[key].join(' – ')}</small>
            </span>
            <input
              type="number"
              aria-label={title}
              required
              min={ranges[key][0]}
              max={ranges[key][1]}
              value={draft[key] || ''}
              onChange={(e) => {
                set({ ...draft, [key]: Number(e.target.value) });
                confirm(false);
              }}
            />
            {unit}
          </label>
        ))}
        <p className="pool-tip">
          规则变更将重算现有客户的回收日期。已入公海的客户保留原冷却期。客户主动回信后可提前分配。
        </p>
        <label className="rule-check">
          <input type="checkbox" checked={confirmed} onChange={(e) => confirm(e.target.checked)} />
          我已核对对现有客户的影响
        </label>
        <div>
          <button
            className="btn"
            type="button"
            onClick={() => {
              set({ ...defaults });
              confirm(false);
            }}
          >
            恢复默认值
          </button>
          <button className="btn primary" disabled={!confirmed}>
            保存规则
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function CycleLine({ c, p }: { c: Customer; p: Props }) {
  const rules = p.rules || defaults;
  const cycle = evaluateCycle(c, p, rules);
  const blocked = releaseBlock(c, p);
  const hot = ['review', 'auto'].includes(cycle.stage);
  return (
    <div className={'cycle-line' + (hot ? ' hot' : '')}>
      <header>
        <span>
          <Timer size={16} />
          {hot ? '待回收' : cycle.stage === 'wait' ? '等待回复' : '联系进度'}
        </span>
        <b>
          {cycle.count} / {rules.limit} 封
        </b>
        {c.owner && (
          <button type="button" className="textlink" onClick={() => p.release?.(c.id)}>
            移入公海 <ArrowRight size={14} />
          </button>
        )}
      </header>
      <div className="cycle-progress">
        {Array.from({ length: rules.limit }, (_, i) => (
          <i key={i} data-on={i < cycle.count} />
        ))}
      </div>
      <p>
        {blocked || cycle.reason}
        {!blocked && cycle.reviewOn
          ? ' · ' + cycle.reviewOn + ' 待回收，' + cycle.autoOn + ' 起可自动回收'
          : !blocked && cycle.nextOn && ['normal', 'warn'].includes(cycle.stage)
            ? ' · ' + cycle.nextOn + ' 起可计下一封'
            : ''}
      </p>
      <small>
        已同步外发 {cycle.total} 封 · 首次 {stamp(cycle.firstSent)} · 最近 {stamp(cycle.lastSent)}
      </small>
    </div>
  );
}
export function Release({
  c,
  data,
  submit,
  close,
}: {
  c: Customer;
  data: Data;
  submit: Submit;
  close: () => void;
}) {
  const block = releaseBlock(c, data),
    rules = data.rules || defaults,
    cycle = evaluateCycle(c, data, rules);
  const ready = ['review', 'auto'].includes(cycle.stage);
  const [reason, set] = useState(ready ? '连续 ' + cycle.count + ' 封未回复，已完成复核' : '');
  return (
    <Modal title="移入客户公海" close={close}>
      <form
        className="pool-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!block && (await submit({ type: 'release', id: c.id, value: reason }))) close();
        }}
      >
        <h3>{c.name}</h3>
        {block ? (
          <p className="pool-tip">{block}</p>
        ) : (
          <>
            <p>
              本轮计入 {cycle.count} 封。{!ready && '尚未达到自动回收条件，这是一次主动移交。'}
              移交后，原销售将失去客户访问权。历史记录保留，冷却 {rules.cooldown} 个自然日后由主管重新分配。
            </p>
            <label>
              回收原因
              <textarea
                required
                placeholder="说明本轮联系情况和移交原因"
                rows={3}
                maxLength={300}
                value={reason}
                onChange={(e) => set(e.target.value)}
              />
            </label>
            <p className="pool-tip">如客户拒绝、退订或发生硬退信，请在「记录跟进」中选「已停联」。</p>
          </>
        )}
        <div>
          <button type="button" className="btn" onClick={close}>
            返回
          </button>
          {!block && (
            <button className="btn primary" disabled={!reason.trim()}>
              确认移入公海
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
function Assign({ c, p, submit, close }: { c: Customer; p: Props; submit: Submit; close: () => void }) {
  const pool = c.pool!,
    status = publicStatus(c),
    can = ['可分配', '客户来信'].includes(status);
  const [to, set] = useState('');
  const candidates =
    p.members?.filter((m) => m.active && m.role !== 'operations' && m.name !== pool.priorOwner) || [];
  return (
    <Modal title={can ? '重新分配' : '回收详情'} close={close}>
      <form
        className="pool-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (can && to && (await submit({ type: 'assignPool', id: c.id, value: to }))) close();
        }}
      >
        <h3>{c.name}</h3>
        <p>{[c.country, c.product, c.contact, c.email].filter(Boolean).join(' · ')}</p>
        <p className="pool-tip">
          {pool.priorOwner} · 第 {pool.times} 次回收 · {stamp(pool.releasedAt)}
          <br />
          {pool.reason}
          <br />
          {status === '客户来信'
            ? '冷却期间收到客户来信，请及时指定负责人。'
            : c.mailHold || (status === '已停联' ? '已停联，不可分配' : '冷却至 ' + stamp(pool.availableAt))}
        </p>
        <details>
          <summary>查看历史动态（{c.history.length}）</summary>
          {c.history.map((e, i) => (
            <p key={i}>
              <small>
                {stamp(e.at)} · {e.kind}
              </small>
              {e.text}
            </p>
          ))}
        </details>
        {can && (
          <>
            <label>
              新负责人
              <select required value={to} onChange={(e) => set(e.target.value)}>
                <option value="">请选择其他在职成员</option>
                {candidates.map((m) => (
                  <option key={m.name}>{m.name}</option>
                ))}
              </select>
            </label>
            <p>
              {candidates.length
                ? '新负责人将看到完整历史，本轮计数重新开始。分配不会触发开发信。'
                : '请先在「团队与提醒」中添加其他在职成员。'}
            </p>
          </>
        )}
        <div>
          <button type="button" className="btn" onClick={close}>
            返回
          </button>
          {can && (
            <button className="btn primary" disabled={!to}>
              确认分配
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
const views = ['全部公海', '可分配', '冷却中', '客户来信', '待回收'];
const icons = [UsersRound, ArrowRight, Timer, MailCheck, Inbox];
export function Pool({ p, submit }: { p: Props; submit: Submit }) {
  const [view, choose] = useState(0),
    [search, setSearch] = useState(''),
    [selected, select] = useState(''),
    [config, setConfig] = useState(false);
  const [page, setPage] = useState(0);
  if (!p.canManage) return null;
  const rules = p.rules || defaults;
  const pool = p.customers
    .filter((c) => c.pool?.state === 'public')
    .map((c) => ({ c, status: publicStatus(c), date: c.pool!.releasedAt, until: c.pool!.availableAt }))
    .sort(
      (a, b) =>
        Number(b.status === '客户来信') - Number(a.status === '客户来信') || b.date.localeCompare(a.date),
    );
  const review = p.customers
    .flatMap((c) => {
      if (!c.owner || c.pool?.state === 'public') return [];
      const cycle = evaluateCycle(c, p, rules);
      return ['review', 'auto'].includes(cycle.stage)
        ? [{ c, status: '待回收', date: cycle.reviewOn, until: cycle.autoOn }]
        : [];
    })
    .sort((a, b) => a.until.localeCompare(b.until));
  const groups = [pool, ...views.slice(1, 4).map((v) => pool.filter((x) => x.status === v)), review];
  const found = groups[view].filter(
    ({ c }) =>
      matches(c, search) ||
      (c.owner || c.pool?.priorOwner || '').toLowerCase().includes(search.trim().toLowerCase()),
  );
  const active = Math.min(page, Math.max(0, Math.ceil(found.length / 10) - 1));
  const target = pool.find((x) => x.c.id === selected)?.c;
  const isReview = view === 4;
  return (
    <section className="pool">
      <div className="pool-intro">
        <p>回收客户由主管重新分配。新询盘请到「客户管理」的「未分配」查看。</p>
        <button className="btn" onClick={() => setConfig(true)}>
          <Settings2 size={16} />
          回收规则
        </button>
      </div>
      <div className="pool-stats">
        {views.map((v, i) => {
          const Icon = icons[i];
          return (
            <button
              key={v}
              aria-pressed={view === i}
              onClick={() => {
                choose(i);
                setPage(0);
                setSearch('');
              }}
            >
              <span>
                <Icon size={16} />
                {v}
              </span>
              <b>{groups[i].length}</b>
            </button>
          );
        })}
      </div>
      <div className="sheet pool-list">
        <div className="pool-tools">
          <b>
            {views[view]} · {found.length}
          </b>
          <label>
            <Search size={16} />
            <input
              type="search"
              placeholder="搜索公司、联系人或负责人"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
            />
          </label>
        </div>
        <div className="pool-table">
          <div className="pool-row colhead">
            <span>客户 / 市场</span>
            <span>{isReview ? '负责人' : '原负责人'}</span>
            <span>{isReview ? '复核开始' : '回收日期 / 原因'}</span>
            <span>{isReview ? '预计自动回收' : '状态 / 冷却结束'}</span>
            <span>操作</span>
          </div>
          {found.slice(active * 10, active * 10 + 10).map(({ c, date, status, until }) => {
            const can = ['可分配', '客户来信'].includes(status);
            const open = () => (isReview ? p.openCustomer(c.id) : select(c.id));
            return (
              <div className="pool-row" key={c.id}>
                <button className="pool-name" onClick={open}>
                  <Mark name={c.name} />
                  <span>
                    <b>{c.name}</b>
                    <small>
                      {c.country} · {c.product}
                    </small>
                  </span>
                </button>
                <span>{isReview ? c.owner : c.pool?.priorOwner}</span>
                <span>
                  {isReview ? date : stamp(date).slice(0, 10)}
                  <small>
                    {isReview ? '累计 ' + evaluateCycle(c, p, rules).count + ' 封未回复' : c.pool?.reason}
                  </small>
                </span>
                <span>
                  {isReview ? (
                    until
                  ) : (
                    <>
                      <span
                        className={
                          'crm-status ' +
                          (status === '客户来信'
                            ? 'purple'
                            : can
                              ? 'green'
                              : status === '冷却中'
                                ? 'blue'
                                : 'gray')
                        }
                      >
                        {status}
                      </span>
                      <small>{stamp(until)}</small>
                    </>
                  )}
                </span>
                <button className="textlink" onClick={open}>
                  {isReview ? '去复核' : can ? '重新分配' : '查看详情'}
                  <ArrowRight size={14} />
                </button>
              </div>
            );
          })}
        </div>
        {!found.length && <Empty>暂无符合条件的客户</Empty>}
        {found.length > 10 && (
          <div className="pool-pager">
            <button className="btn" disabled={!active} onClick={() => setPage(active - 1)}>
              上一页
            </button>
            {active + 1} / {Math.ceil(found.length / 10)}
            <button
              className="btn"
              disabled={(active + 1) * 10 >= found.length}
              onClick={() => setPage(active + 1)}
            >
              下一页
            </button>
          </div>
        )}
      </div>
      <div className="pool-note">
        <History size={18} />
        <p>
          连续 {rules.limit} 封未回复，间隔至少 {rules.gap} 个工作日。末封后等待 {rules.wait} 个工作日，再复核{' '}
          {rules.grace} 个工作日。回收后冷却 {rules.cooldown} 个自然日。
          <br />
          {p.team
            ? '自动回收仅在定时任务运行且邮箱近期完整同步后执行。'
            : '演示空间仅模拟人工操作，不运行后台定时任务。'}{' '}
          工作日按客户所在市场计算。
        </p>
      </div>
      {config && <Settings rules={rules} submit={submit} close={() => setConfig(false)} />}
      {target && <Assign c={target} p={p} submit={submit} close={() => select('')} />}
    </section>
  );
}
