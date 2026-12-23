import { useEffect, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowUpRight,
  Check,
  Mail,
  RefreshCw,
  Search,
  Undo2,
  UserRoundPlus,
} from 'lucide-react';
import { clock, dayKey, type Data } from './model';
import { Empty, Mark, Modal } from './Shared';
import './lead-review.css';

type Lead = {
  domain: string;
  company: string;
  country: string;
  product: string;
  email: string;
  owner: string;
  replyCount: number;
  lastReply: string;
  excerpt: string;
  dismissed: boolean;
  blocked: boolean;
  duplicate: boolean;
  assignedOnly: boolean;
};
type Queue = { items: Lead[]; unmatched: number };
type Action = 'convert' | 'dismiss' | 'restore';
type Props = { data: Data; initialDomain?: string; onDone: () => Promise<void> };
const endpoint = '/api/crm/leads';
const labels = { convert: '已转入客户管理', dismiss: '已忽略', restore: '已恢复到待审核' };

function restriction(item: Lead) {
  if (item.blocked) return '转入受限';
  if (item.duplicate) return '重复线索';
  return '';
}

function LeadDetail({
  item,
  data,
  busy,
  back,
  save,
}: {
  item: Lead;
  data: Data;
  busy: boolean;
  back: () => void;
  save: (action: Action, owner?: string) => Promise<void>;
}) {
  const members = data.members?.filter((m) => m.active && m.role !== 'operations') ?? [];
  const [owner, setOwner] = useState(item.owner || '');
  const [confirming, confirm] = useState(false);
  const validOwner = !!owner && members.some((m) => m.name === owner);
  const locked = restriction(item);
  const company = item.company || item.domain;
  const historical = item.assignedOnly || !item.replyCount;
  return (
    <article className="lr-detail" aria-label="核对线索">
      <button className="lr-back textlink" disabled={busy} onClick={back}>
        <ArrowLeft size={15} />
        返回列表
      </button>
      <div className="lr-identity">
        <Mark name={company} size={42} />
        <div>
          <h2>{company}</h2>
          <p>{item.domain}</p>
        </div>
      </div>
      <dl className="lr-meta">
        <div>
          <dt>市场</dt>
          <dd>{item.country || '未填写'}</dd>
        </div>
        <div>
          <dt>产品</dt>
          <dd>{item.product || '未填写'}</dd>
        </div>
        <div>
          <dt>联系邮箱</dt>
          <dd>{item.email || '待核实'}</dd>
        </div>
        <div>
          <dt>原负责人</dt>
          <dd>{item.owner || '未分配'}</dd>
        </div>
      </dl>
      <section className="lr-evidence">
        <div className="lr-line">
          <b>{historical ? '历史分配记录' : '最近来信摘录'}</b>
          {item.lastReply && (
            <small>
              {dayKey(new Date(item.lastReply))} {clock(item.lastReply)} 北京时间
            </small>
          )}
        </div>
        {historical ? (
          <p>仅有负责人记录，尚未找到客户回信。请先向原负责人核实客户关系。</p>
        ) : (
          <blockquote dir="auto">{item.excerpt?.trim() || '暂无摘录，请查看原始拓客记录。'}</blockquote>
        )}
        <div className="lr-line">
          <small>
            {historical ? '无回信记录' : '系统识别 ' + item.replyCount + ' 封来信，客户意向需人工核实。'}
          </small>
          <a
            href={'/admin/outreach.html#company=' + encodeURIComponent(item.domain)}
            target="_blank"
            rel="noreferrer"
          >
            查看拓客记录
            <ArrowUpRight size={15} />
          </a>
        </div>
      </section>
      {locked && (
        <p className="lr-warning">
          {locked}。
          {item.blocked ? '请先在拓客记录中核实停联、关闭或发信状态。' : '请核对现有客户档案，避免重复建档。'}
        </p>
      )}
      <div className="lr-actions">
        {item.dismissed ? (
          <>
            <small>恢复后仅回到待审核列表。</small>
            <button className="btn" disabled={busy} onClick={() => save('restore')}>
              <Undo2 size={15} />
              恢复
            </button>
          </>
        ) : (
          <>
            <button className="btn" disabled={busy} onClick={() => save('dismiss')}>
              <Archive size={15} />
              忽略
            </button>
            {!locked && (
              <button className="btn primary" disabled={busy} onClick={() => confirm(true)}>
                <UserRoundPlus size={16} />
                转入 CRM
              </button>
            )}
          </>
        )}
      </div>
      {confirming && !locked && !item.dismissed && (
        <Modal
          title="确认转入客户管理"
          close={() => {
            if (!busy) confirm(false);
          }}
        >
          <div className="chooser lr-confirm">
            <p>
              <b>{company}</b> · {item.domain}
            </p>
            <p>
              {historical
                ? '未找到客户回信。仅在已核实存量客户身份后转入。'
                : '请确认是真人有效回复，排除自动回执、工单和拒绝来信。'}
            </p>
            <label>
              客户负责人
              <select
                value={validOwner ? owner : ''}
                disabled={busy}
                onChange={(e) => setOwner(e.target.value)}
              >
                <option value="">请选择负责人</option>
                {members.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name}
                    {m.name === item.owner ? '（原负责人）' : ''}
                  </option>
                ))}
              </select>
            </label>
            {!members.length && <small>暂无可分配成员，请先启用团队账号。</small>}
            <small>仅建立客户档案，不创建商机。排队中的首封开发信将取消。</small>
            <div className="lr-actions">
              <button className="btn" disabled={busy} onClick={() => confirm(false)}>
                取消
              </button>
              <button
                className="btn primary"
                disabled={!validOwner || busy}
                onClick={async () => {
                  await save('convert', owner);
                  confirm(false);
                }}
              >
                <Check size={16} />
                {busy ? '正在转入…' : '已核实，确认转入'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </article>
  );
}

export function LeadReview({ data, initialDomain, onDone }: Props) {
  const [queue, setQueue] = useState<Queue>();
  const [dismissed, showDismissed] = useState(false);
  const [domain, select] = useState('');
  const [query, search] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  const [notice, notify] = useState('');
  const [refresh, reload] = useState(0);
  const [target, setTarget] = useState(initialDomain?.trim().toLowerCase());
  useEffect(() => {
    if (!data.canManage) return;
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch(endpoint, { cache: 'no-store', signal: controller.signal });
        const body = await res.json();
        if (!res.ok || !Array.isArray(body.items)) throw Error(body.error || '无法获取待审核线索。');
        if (controller.signal.aborted) return;
        if (target) {
          const found = body.items.find((item: Lead) => item.domain === target);
          if (found) {
            showDismissed(found.dismissed);
            select(found.domain);
          } else {
            notify('该公司不在审核列表中，可能已转入或不符合条件。');
            select(target);
          }
        }
        setQueue(body);
      } catch (e) {
        if (!controller.signal.aborted) fail(e instanceof Error ? e.message : '读取失败，请刷新重试。');
      }
    }
    load();
    return () => controller.abort();
  }, [data.canManage, refresh, target]);
  if (!data.canManage) return <Empty>仅团队主管可审核拓客线索。</Empty>;
  const items = queue?.items ?? [];
  const ignored = items.filter((l) => l.dismissed).length;
  const filtered = items.filter(
    (l) =>
      l.dismissed === dismissed &&
      [l.company, l.domain, l.email, l.country, l.owner]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const active = domain ? filtered.find((l) => l.domain === domain) : filtered[0];
  function refetch() {
    fail('');
    if (queue) setTarget(undefined);
    setQueue(undefined);
    reload((n) => n + 1);
  }
  async function save(action: Action, owner?: string) {
    if (!active || busy || (action === 'convert' && (active.dismissed || restriction(active) || !owner)))
      return;
    setBusy(true);
    fail('');
    notify('');
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, domain: active.domain, owner }),
      });
      const body = await res.json();
      if (!res.ok || !body.ok) throw Error(body.error || '保存失败，请刷新核对。');
      notify((active.company || active.domain) + ' ' + labels[action] + '。');
      select('');
      refetch();
      try {
        await onDone();
      } catch {
        fail('变更已保存，客户列表未能同步，请刷新页面。');
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : '网络异常，请刷新核实后再操作。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="sheet lr-review" aria-label="线索审核" aria-busy={busy}>
      <div className="lr-bar">
        <div>
          <h2>拓客线索审核</h2>
          <p>核实有效回复或历史分配后再转入。忽略不影响原拓客记录，有新回信时会重新待审。</p>
        </div>
        <div className="lr-line">
          <a href="/admin/outreach.html#unmatched" target="_blank" rel="noreferrer">
            <Mail size={16} />
            待认领邮件{queue && ' ' + queue.unmatched}
            <ArrowUpRight size={15} />
          </a>
          <button
            className="iconbtn"
            aria-label="刷新线索"
            disabled={busy || (!queue && !error)}
            onClick={() => {
              notify('');
              refetch();
            }}
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>
      {notice && (
        <div role="status" className="lr-note">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="lr-warning">
          {error}
        </div>
      )}
      {!queue ? (
        !error && <Empty>正在加载线索…</Empty>
      ) : (
        <div className={'lr-split' + (domain && active ? ' lr-open' : '')}>
          <div className="lr-inbox">
            <div className="lr-filters">
              <div className="lr-tabs">
                {[false, true].map((tab) => (
                  <button
                    key={String(tab)}
                    aria-pressed={dismissed === tab}
                    disabled={busy}
                    onClick={() => {
                      showDismissed(tab);
                      select('');
                      search('');
                      notify('');
                    }}
                  >
                    {tab ? '已忽略' : '待审核'} <b>{tab ? ignored : items.length - ignored}</b>
                  </button>
                ))}
              </div>
              <label className="lr-search">
                <Search size={15} />
                <input
                  type="search"
                  disabled={busy}
                  aria-label="搜索线索"
                  placeholder="公司、域名、邮箱、市场或负责人"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value);
                    select('');
                    notify('');
                  }}
                />
              </label>
            </div>
            <div className="lr-list">
              {filtered.map((l) => (
                <button
                  key={l.domain}
                  aria-current={l === active}
                  disabled={busy}
                  onClick={() => {
                    select(l.domain);
                    notify('');
                  }}
                >
                  <span className="lr-line">
                    <strong>{l.company || l.domain}</strong>
                    <small>{l.lastReply && dayKey(new Date(l.lastReply)).slice(5)}</small>
                  </span>
                  <span className="lr-line">
                    <span
                      className={
                        'crm-status ' + (restriction(l) ? 'amber' : l.assignedOnly ? 'gray' : 'purple')
                      }
                    >
                      {restriction(l) || (l.assignedOnly ? '历史分配' : '来信待核实')}
                    </span>
                    <small>{l.country || l.domain}</small>
                  </span>
                </button>
              ))}
              {!filtered.length && (
                <Empty>{query ? '没有匹配的线索' : dismissed ? '暂无已忽略线索' : '没有待审核线索'}</Empty>
              )}
            </div>
          </div>
          {active ? (
            <LeadDetail
              key={active.domain}
              item={active}
              data={data}
              busy={busy}
              back={() => select('')}
              save={save}
            />
          ) : (
            <Empty>{items.length ? '请选择一条线索查看详情。' : '有新的待核实回复时，会在这里显示。'}</Empty>
          )}
        </div>
      )}
    </section>
  );
}
