import { useState, useEffect, useRef } from 'react';
import {
  LayoutDashboard,
  BriefcaseBusiness,
  Building2,
  Columns3,
  CalendarDays,
  UserRoundPlus,
  Search,
  Bell,
  PanelLeft,
  Plus,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  PanelLeftClose,
  Check,
  ArrowRight,
  UsersRound,
  CircleHelp,
  Database,
  FlaskConical,
  RotateCcw,
  ShieldCheck,
  UserRound,
  X,
  RefreshCw,
  CalendarPlus,
  Handshake,
  ExternalLink,
  CircleDot,
  ListChecks,
  BellRing,
  Settings2,
  ChartNoAxesCombined,
  FileSpreadsheet,
  Inbox as LeadIcon,
  LibraryBig,
} from 'lucide-react';
import { type Data, type Props, dayKey, owners, shift, clock, dateLabel } from './model';
import { seed } from './seed';
import { type Live, snapshot } from './source';
import { Avatar, Mark, Modal, Empty, filters, queue, group, matches } from './Shared';
import Overview, { Workbench } from './Overview';
import { DealEditor } from './Commercial';
import { Directory, Inbox, TaskBoard, type Delivery, type SharedItem } from './Desk';
import { demoWorkspace, alerts, changes, handoff } from './operations';
import { Detail, Editor, type FormRequest, type Commit, addLog } from './Record';
import Calendar from './Calendar';
import Pipeline from './Pipeline';
import Accounts from './Accounts';
import TeamReport from './TeamReport';
import { Pool, Release, type PoolOp } from './Pool';
import { transition, publicStatus } from '../lib/crm/pool.mjs';
import { trialView, trialHeaders, leaveTrial } from './trial';
import TeamLogin from './TeamLogin';
import { BulkImport } from './BulkImport';
import { LeadReview } from './LeadReview';
import { OperationsDesk } from './OperationsDesk';
import { profileOperation, type Customer } from './model';
import './admission.css';

type LinkMatch = { id: string; name: string; domain: string; company: string };
class ConfirmLink extends Error {
  constructor(readonly matches: LinkMatch[]) {
    super('请确认需要关联的公司。');
  }
}

const key = 'nexbody.crm.preview.3';
class LoginRequired extends Error {}
const pages = [
  '销售总览',
  '销售工作台',
  '客户管理',
  '商机管道',
  '会议日历',
  '跟进任务',
  '消息中心',
  '团队与提醒',
  '客户公海',
  '团队业绩',
  '待确认线索',
];
const pageIcons = [
  LayoutDashboard,
  BriefcaseBusiness,
  Building2,
  Columns3,
  CalendarDays,
  ListChecks,
  BellRing,
  Settings2,
  LibraryBig,
  ChartNoAxesCombined,
  LeadIcon,
];
type Popup = 'source' | 'search' | 'new' | 'help' | 'identity' | 'reset' | '';
type Team = {
  pendingLeads?: number;
  staleSync?: boolean;
  data: Data;
  version: string;
  outbox?: Delivery[];
  collab?: SharedItem[];
  sync?: string;
  partial?: boolean;
};
const hosted = ['http:', 'https:'].includes(location.protocol);
const initialTeam = hosted && (!!trialView || new URLSearchParams(location.search).get('space') === 'team');
async function requestTeam(payload?: unknown): Promise<Team> {
  const res = await fetch('/api/crm', {
    method: payload ? 'POST' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...trialHeaders() },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const result = await res.json();
  if (res.status === 409 && result.confirmations?.length) throw new ConfirmLink(result.confirmations);
  if (res.status === 401 && trialView) location.replace('/');
  if (res.status === 401 && !trialView && payload) location.replace('/admin/crm.html?space=team');
  if (res.status === 401 || res.status === 403)
    throw new LoginRequired(result.error || '请重新登录团队空间。');
  if (!res.ok || !result.data) throw Error(result.error || '团队服务暂时不可用。');
  return {
    ...result,
    staleSync: !!result.sync && Date.now() - Date.parse(result.sync) > 7200000,
  };
}
function demoData(today: string) {
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null');
    if (cached?.customers && cached.deals && cached.meetings) return demoWorkspace(cached, today);
  } catch {}
  return demoWorkspace(seed(today), today);
}
function Logo() {
  return (
    <div className="wordmark">
      <svg width="30" height="27" viewBox="0 0 32 28" fill="none" aria-hidden>
        <path d="M0 26 7 2H14L7 26Z" fill="#6857f0" />
        <path d="M7 2H15L25 26H17Z" fill="#4632c4" />
        <path d="M17 26 24 2H32L25 26Z" fill="#8170ff" />
      </svg>
      NEXBODY<span>CRM</span>
    </div>
  );
}
function Space({
  active,
  change,
  reset,
  team,
  connect,
  initialError,
}: {
  active: boolean;
  change: (value: Live | null) => void;
  reset: () => void;
  team: boolean;
  connect: (value: Team) => void;
  initialError: string;
}) {
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);
  const hosted = ['http:', 'https:'].includes(location.protocol);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function read() {
    setBusy(true);
    setError('');
    const ac = new AbortController();
    controller.current = ac;
    try {
      const res = await fetch('/api/outreach/accounts', {
        cache: 'no-store',
        credentials: 'same-origin',
        redirect: 'error',
        signal: ac.signal,
      });
      if (res.status === 401 || res.status === 403) return setError('需要网站管理员登录');
      if (!res.ok) throw Error();
      change(snapshot(await res.json()));
    } catch {
      if (!ac.signal.aborted) setError('暂时无法读取拓客库，请核对官网接口与授权。');
    } finally {
      setBusy(false);
    }
  }
  if (trialView)
    return (
      <div className="chooser">
        <p>使用脱敏的拓客库副本。测试修改仅保存在本机，邮件与自动回收均已关闭。</p>
        <button onClick={() => location.reload()}>
          <RefreshCw />
          刷新试用数据
        </button>
        <button onClick={() => void leaveTrial().catch(() => setError('退出未完成，请重试。'))}>
          退出试用账号
        </button>
        {error && <p className="late">{error}</p>}
      </div>
    );
  if (team)
    return (
      <div className="chooser">
        <p>这是正式 CRM。修改会保存到团队数据库，会议提醒按负责人设置发送。</p>
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              connect(await requestTeam());
            } catch (e) {
              if (e instanceof LoginRequired) location.reload();
              else setError('刷新失败，请稍后重试。');
            } finally {
              setBusy(false);
            }
          }}
        >
          <RefreshCw />
          刷新团队数据
        </button>
        <button onClick={() => window.open('/admin/crm.html', '_blank', 'noopener,noreferrer')}>
          <FlaskConical />
          在新窗口使用演示数据
        </button>
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const res = await fetch('/api/crm?logout=1', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
              });
              if (!res.ok) throw Error();
              location.replace('/admin/crm.html?space=team');
            } catch {
              setError('退出未完成，请重试。');
              setBusy(false);
            }
          }}
        >
          退出正式账号
        </button>
        {error && <p className="late">{error}</p>}
      </div>
    );
  return (
    <div className="chooser">
      <button disabled={busy} onClick={() => change(null)} className={!active && !team ? 'chosen' : ''}>
        <FlaskConical />
        <span>
          <b>演示空间</b>使用虚构记录，可在本机编辑和重置。不会发送邮件。
        </span>
        {!active && !team ? <Check /> : <ArrowRight />}
      </button>
      <button disabled={busy || !hosted} onClick={() => location.assign('/admin/crm.html?space=team')}>
        <UsersRound />
        <span>
          <b>正式 CRM</b>
          {hosted
            ? '用已登记的企业邮箱登录，修改会保存到团队数据库。'
            : '需从官网服务进入，离线演示不会联网。'}
        </span>
        <ShieldCheck />
      </button>
      <button disabled={busy || !hosted} onClick={read} className={active ? 'chosen' : ''}>
        <Database />
        <span>
          <b>{busy ? '正在读取…' : active ? '刷新拓客库' : '现有拓客库 · 只读'}</b>
          {hosted
            ? '使用官网管理员会话读取客户、沟通记录和会议。'
            : '独立文件仅开放演示。随官网运行时可使用原管理员账号。'}
        </span>
        {active ? <RefreshCw /> : <ShieldCheck />}
      </button>
      {error && (
        <p className="late">
          {error}
          {error.includes('管理员') && (
            <a href="/api/admin/analytics-login?target=outreach" target="_blank" rel="noreferrer">
              　登录官网后返回重试 ↗
            </a>
          )}
        </p>
      )}
      {!active && !team && (
        <button className="reset" onClick={reset}>
          <RotateCcw size={15} /> 重置演示数据
        </button>
      )}
    </div>
  );
}
export default function App() {
  const [today, setToday] = useState(() => dayKey());
  const [demo, setDemo] = useState<Data>(() => demoData(today));
  const [live, setLive] = useState<Live | null>(null);
  const [team, setTeam] = useState<Team>();
  const [startError, setStartError] = useState('');
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const [joining, setJoining] = useState(initialTeam);
  const [offline, setOffline] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [previewAs, preview] = useState('');
  const asSeller = !team && !live && !!previewAs;
  const personal = demo.customers.filter((c) => c.owner === previewAs && c.pool?.state !== 'public');
  const personalIds = new Set(personal.map((c) => c.id));
  const full: Data =
    team?.data ||
    live?.data ||
    (asSeller
      ? {
          ...demo,
          user: previewAs,
          canManage: false,
          customers: personal,
          tasks: demo.tasks?.filter((t) => personalIds.has(t.customerId)),
          meetings: demo.meetings.filter((m) => personalIds.has(m.customerId)),
          deals: demo.deals.filter((d) => personalIds.has(d.customerId)),
        }
      : demo);
  const pooled = full.customers.filter((c) => c.pool?.state === 'public');
  const publicIds = new Set(pooled.map((c) => c.id));
  const data: Data = {
    ...full,
    customers: full.customers.filter((c) => !publicIds.has(c.id)),
    tasks: full.tasks?.filter((t) => !publicIds.has(t.customerId)),
    deals: full.deals.filter((d) => !publicIds.has(d.customerId)),
    meetings: full.meetings.filter((m) => !publicIds.has(m.customerId)),
  };
  const [releaseId, setRelease] = useState('');
  const releasing = data.customers.find((c) => c.id === releaseId);
  const [tab, setTab] = useState(0);
  const [importing, setImporting] = useState(false);
  const [linkPrompt, askLink] = useState<{
    items: LinkMatch[];
    resolve: (approved: boolean) => void;
  }>();
  const linkedIds = useRef(new Map<string, string>());
  const teamMode = !!team && !trialView;
  const [lead, setLead] = useState('');
  const [filter, setFilter] = useState(filters[0]);
  const [product, setProduct] = useState('');
  const [days, setDays] = useState(30);
  const [popup, setPopup] = useState<Popup>('');
  const [selected, setSelected] = useState('');
  const [owner, setOwner] = useState('');
  const [search, setSearch] = useState('');
  const [collapsed, collapse] = useState(false);
  const [mobile, showNav] = useState(false);
  const [toast, setToast] = useState('');
  const [form, setForm] = useState<FormRequest>();
  const [rev, setRev] = useState(0);
  const msgTimer = useRef<number>(0);
  const readOnly = !!live;
  const choices = [
    ...new Set([
      ...(data.members || []).filter((m) => m.active && m.role !== 'operations').map((m) => m.name),
      ...data.customers.map((c) => c.owner).filter(Boolean),
    ]),
  ];
  const customers = owner ? data.customers.filter((c) => c.owner === owner) : data.customers;
  const ids = new Set(customers.map((c) => c.id));
  const selectedCustomer = full.customers.find((c) => c.id === selected);
  const inboundPool = pooled.filter((c) => publicStatus(c) === '客户来信').length;
  const todo = queue(customers, today);
  const counts = filters.map((t) => customers.filter((c) => group(c, t, today)).length);
  const items = alerts(data, today).filter((i) => !owner || i.owner === owner);
  const actionCount = items.length + (team?.collab?.length || 0);
  function notify(message: string) {
    setToast(message);
    clearTimeout(msgTimer.current);
    msgTimer.current = window.setTimeout(() => setToast(''), 2700);
  }
  function go(n: number, q = '') {
    if (n !== 10 && new URLSearchParams(location.search).has('lead')) {
      setLead('');
      history.replaceState(null, '', location.pathname + '?space=team');
    }
    setRelease('');
    if (n >= 7) setOwner('');
    setFilter(n === 2 && q ? q : filters[0]);
    setProduct(n === 3 ? q : '');
    setRev((v) => v + 1);
    setTab(n);
    setPopup('');
    setSelected('');
    setForm(undefined);
    showNav(false);
    window.scrollTo(0, 0);
  }
  function pick(name: string) {
    setOwner(name);
    setPopup('');
    showNav(false);
    setRev((v) => v + 1);
  }
  function source(value: Live | null) {
    preview('');
    setTeam(undefined);
    setStartError('');
    if (hosted) history.replaceState(null, '', location.pathname);
    setLive(value);
    pick('');
    go(0);
  }
  function connect(value: Team) {
    preview('');
    setOffline(false);
    setLive(null);
    setTeam(value);
    setStartError('');
    pick('');
    go(0);
    history.replaceState(null, '', location.pathname + '?space=team');
  }
  useEffect(() => {
    if (!initialTeam) return;
    const params = new URLSearchParams(location.search);
    let current = true;
    requestTeam()
      .then((value) => {
        if (!current) return;
        setTeam(value);
        if (!trialView && params.has('lead') && value.data.canManage) {
          setLead(params.get('lead') || '');
          setTab(10);
          return;
        }
        const id = params.get('customer');
        if (id && value.data.customers.some((c) => c.id === id)) setSelected(id);
        else if (id) setTab(6);
      })
      .catch((e) => {
        if (current) {
          setStartError(e instanceof LoginRequired && !trialView ? '' : e.message || '团队连接失败');
        }
      })
      .finally(() => {
        if (current) setJoining(false);
      });
    return () => {
      current = false;
    };
  }, []);
  // Only refresh an idle workspace. Never replace unsaved edits with a newer snapshot.
  useEffect(() => {
    if (!team || form || popup || saving || selected || failure) return;
    let cancelled = false,
      busy = false;
    async function refresh() {
      if (busy || document.hidden || document.querySelector('dialog[open]')) return;
      busy = true;
      try {
        const value = await requestTeam();
        if (!cancelled && !document.querySelector('dialog[open]')) {
          setTeam(value);
          setOffline(false);
          if (!value.data.canManage && tab >= 7) go(0);
        }
      } catch (error) {
        if (!cancelled && error instanceof LoginRequired) {
          setTeam(undefined);
          setOwner('');
          setStartError(error.message);
          go(0);
          if (trialView) location.replace('/');
        } else if (!cancelled) setOffline(true);
      } finally {
        busy = false;
      }
    }
    const timer = window.setInterval(refresh, 120000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [team, form, popup, saving, selected, failure, tab]);
  async function syncMail() {
    if (!team?.data.canManage || trialView || syncing || saving) return;
    setSyncing(true);
    try {
      const r = await fetch('/api/crm?sync=1', {
        method: 'POST',
        cache: 'no-store',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (r.status === 401) {
        location.reload();
        return;
      }
      const s = await r.json();
      if (!r.ok) return notify(s.error || '同步未完成，请稍后重试。');
      if (s.busy) return notify('邮箱正在同步，请稍后刷新。');
      if (!document.querySelector('dialog[open]')) setTeam(await requestTeam());
      notify(s.partial ? '已读取部分邮件，下一轮继续。' : '已同步收件箱和已发送邮件。');
    } catch {
      notify('邮箱同步未完成，请稍后刷新。');
    } finally {
      setSyncing(false);
    }
  }
  function openCustomer(id: string) {
    setSelected(id);
    setPopup('');
    setForm(undefined);
  }
  function edit(f: FormRequest) {
    setPopup('');
    setForm(f);
  }
  async function persist(ops: unknown[]) {
    if (!team || saving) throw Error('请稍后再试。');
    linkedIds.current.clear();
    setSaving(true);
    const send = (items: unknown[]) => requestTeam({ version: team.version, ops: items });
    try {
      setTeam(await send(ops));
    } catch (e) {
      if (!(e instanceof ConfirmLink) || !team.data.canManage) throw e;
      const yes = await new Promise<boolean>((resolve) => askLink({ items: e.matches, resolve }));
      askLink(undefined);
      if (!yes) throw Error('已取消，本次未保存。');
      const matches = new Map(e.matches.map((m) => [m.id, m.domain]));
      const revised = ops.map((raw) => {
        const op = raw as { type: string; id: string; value: Customer };
        const domain = matches.get(op.id);
        if (!domain || op.type !== 'customers') return raw;
        return {
          ...op,
          id: domain,
          link: domain,
          value: { ...op.value, id: domain, domain },
        };
      });
      setTeam(await send(revised));
      linkedIds.current = matches;
    } finally {
      setSaving(false);
    }
  }
  async function saveProfiles(rows: Customer[]) {
    if (data.operationsOnly) {
      await persist(rows.map(profileOperation));
      if (importing) notify('已导入 ' + rows.length + ' 家客户');
    } else {
      await persist(changes(data, { ...data, customers: [...data.customers, ...rows] }));
      pick('');
      go(2);
      notify('已导入 ' + rows.length + ' 家客户');
    }
  }
  async function writeTeam(ops: unknown[]) {
    if (!team || saving) return false;
    if (!ops.length) return true;
    try {
      await persist(ops);
      return true;
    } catch (e) {
      setFailure(e instanceof Error ? e.message : '保存未完成，请重试。');
      return false;
    }
  }
  async function poolSubmit(op: PoolOp) {
    if (readOnly || saving) return false;
    let note = '';
    if (team) {
      if (!(await writeTeam([op]))) return false;
    } else {
      try {
        const next = transition(demo, op, full.user || 'Ling Luo', !!full.canManage) as Data;
        setDemo(next);
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {
          note = ' · 仅当次有效';
        }
      } catch (e) {
        setFailure(e instanceof Error ? e.message : '请核对资料。');
        return false;
      }
    }
    setSelected('');
    notify(
      {
        release: '客户已移入公海',
        assignPool: '客户已分配给 ' + op.value,
        rules: '回收规则已更新',
      }[op.type] + note,
    );
    return true;
  }
  const commit: Commit = async (updated, message, id) => {
    if (readOnly || saving) return false;
    let next = handoff(data, updated);
    if (!team) {
      next.customers = next.customers.map((c) => {
        const old = data.customers.find((a) => a.id === c.id);
        return {
          ...c,
          initialOwner: c.initialOwner || old?.owner || c.owner,
          transfers:
            old && old.owner !== c.owner
              ? [...(old.transfers || []), { at: new Date().toISOString(), owner: c.owner }]
              : c.transfers,
        };
      });
      const existing = new Set(data.customers.map((c) => c.id));
      if (
        next.customers.some(
          (c) =>
            !existing.has(c.id) &&
            demo.customers
              .filter((x) => !existing.has(x.id))
              .some(
                (x) =>
                  x.name.trim().toLowerCase() === c.name.trim().toLowerCase() ||
                  !!(c.domain && x.domain === c.domain) ||
                  !!(c.email && x.email === c.email),
              ),
        )
      ) {
        setFailure('客户已有档案，请联系主管核对。');
        return false;
      }
    }
    if (
      next.customers.some(
        (c) =>
          !c.owner &&
          data.customers.find((x) => x.id === c.id)?.owner &&
          (next.tasks?.some((t) => t.customerId === c.id && !t.done && !t.owner) ||
            next.meetings.some(
              (m) =>
                m.customerId === c.id &&
                !m.owner &&
                m.status === '已确认' &&
                Date.parse(m.start) > Date.now(),
            )),
      )
    ) {
      setFailure('该客户仍有未完成任务或未来会议，请直接指定接收人。');
      return false;
    }
    if (team) {
      if (!(await writeTeam(changes(data, next)))) return false;
    } else {
      const keep = new Set(
        demo.customers
          .filter((c) => (asSeller ? !personalIds.has(c.id) : publicIds.has(c.id)))
          .map((c) => c.id),
      );
      next = {
        ...next,
        canManage: true,
        user: demo.user,
        customers: [...next.customers, ...demo.customers.filter((c) => keep.has(c.id))],
        tasks: [...(next.tasks || []), ...(demo.tasks || []).filter((t) => keep.has(t.customerId))],
        meetings: [...next.meetings, ...demo.meetings.filter((m) => keep.has(m.customerId))],
        deals: [...next.deals, ...demo.deals.filter((d) => keep.has(d.customerId))],
      };
      setDemo(next);
    }
    setForm(undefined);
    if (id) setSelected(team ? linkedIds.current.get(id) || id : id);
    let text = message;
    try {
      if (!team) localStorage.setItem(key, JSON.stringify(next));
    } catch {
      text += ' · 无法写入本机，仅当次有效';
    }
    notify(text);
    return true;
  };
  const scopedDeals = data.deals.filter((d) => ids.has(d.customerId));
  const p: Props = {
    ...data,
    today,
    readOnly,
    customers,
    deals: scopedDeals,
    meetings: data.meetings.filter(
      (m) =>
        !owner ||
        (m.owner || data.customers.find((c) => c.id === m.customerId)?.owner) === owner ||
        m.attendees?.includes(owner),
    ),
    tasks: data.tasks?.filter((t) => !owner || t.owner === owner),
    openCustomer,
    release: setRelease,
    editDeal: (id, customerId, stage) => edit({ kind: 'deal', id, customerId, stage }),
    editMeeting: (id, day, customerId) => edit({ kind: 'meeting', id, day, customerId }),
    moveDeal: (id, stage) => {
      const d = data.deals.find((d) => d.id === id);
      if (!d || stage === d.stage || readOnly) return;
      if (
        stage.startsWith('已') ||
        d.stage.startsWith('已') ||
        (stage === '商务洽谈' && (!d.value || !d.closeDate))
      )
        return edit({ kind: 'deal', id, stage, customerId: d.customerId });
      const closeDate = stage.startsWith('已')
        ? today
        : d.stage.startsWith('已')
          ? shift(today, 14)
          : d.closeDate;
      commit(
        addLog(
          {
            ...data,
            deals: data.deals.map((t) => (t.id === id ? { ...d, stage, closeDate } : t)),
          },
          d.customerId,
          '商机变动',
          d.title + ' · ' + d.stage + ' → ' + stage,
        ),
        '已移至' + stage,
      );
    },
  };
  const actions = {
    ...p,
    go,
    follow: (customerId: string) => edit({ kind: 'follow', customerId }),
  };
  const searchRows = customers.filter((c) => matches(c, search)).slice(0, 10);
  const searchDeals = search.trim()
    ? scopedDeals.filter((d) => d.title.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 4)
    : [];
  function dialog(value: Popup) {
    setSearch('');
    showNav(false);
    setPopup(value);
  }
  function add() {
    if (tab === 2) edit({ kind: 'customer' });
    else if (tab === 3) p.editDeal();
    else if (tab === 4) p.editMeeting();
    else if (tab === 5) edit({ kind: 'task' });
    else dialog('new');
  }
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!document.querySelector('dialog[open]')) {
          setSearch('');
          setPopup('search');
        }
      }
      if (e.key === 'Escape') showNav(false);
    }
    document.addEventListener('keydown', keydown);
    const id = window.setInterval(() => setToday(dayKey()), 60000);
    return () => {
      document.removeEventListener('keydown', keydown);
      clearInterval(id);
    };
  }, []);
  const user = owner || data.user || (readOnly ? '网站管理员' : 'Ling Luo');
  const self = data.members?.find((m) => m.name === data.user);
  const shortDate = new Date(today + 'T12:00:00+08:00').toLocaleDateString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  });
  if (joining) return <div className="crm-empty">正在核对团队访问权限…</div>;
  if (initialTeam && !trialView && !team) return <TeamLogin initialError={startError} />;
  if (trialView && !team)
    return (
      <div className="crm-empty">
        <p>{startError || '暂时无法连接试用空间'}</p>
        <button className="btn" onClick={() => location.reload()}>
          重试
        </button>
        <button className="btn" onClick={() => void leaveTrial().catch(() => location.replace('/'))}>
          返回登录
        </button>
      </div>
    );
  const bulk = teamMode && importing && (
    <BulkImport data={full} onClose={() => setImporting(false)} onImport={saveProfiles} />
  );
  async function refreshWorkspace() {
    setTeam(await requestTeam());
  }
  if (team && data.operationsOnly)
    return (
      <>
        <OperationsDesk
          data={data}
          onSave={saveProfiles}
          onImport={() => setImporting(true)}
          onRefresh={() => location.reload()}
          onExit={async () => {
            const res = await fetch('/api/crm?logout=1', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: '{}',
            }).catch(() => null);
            if (res?.ok) location.replace('/admin/crm.html?space=team');
            else window.alert('退出未完成，请检查网络再试。');
          }}
        />
        {bulk}
        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </>
    );
  return (
    <div className={'app' + (collapsed ? ' slim' : '') + (mobile ? ' open-nav' : '')}>
      {bulk}
      {linkPrompt && (
        <Modal title="核对已有拓客记录" close={() => linkPrompt.resolve(false)}>
          <div className="crm-link-confirm">
            <p>
              以下客户匹配到拓客记录。请逐一核对，确认后将采用右侧域名、关联原有邮件，并取消排队中的首封开发信。
            </p>
            <ul>
              {linkPrompt.items.map((m) => (
                <li key={m.id}>
                  <b>{m.name}</b>
                  <ArrowRight size={16} />
                  <span>
                    {m.company}
                    <small>{m.domain}</small>
                  </span>
                </li>
              ))}
            </ul>
            <footer>
              <button className="btn" onClick={() => linkPrompt.resolve(false)}>
                返回核对
              </button>
              <button className="btn primary" onClick={() => linkPrompt.resolve(true)}>
                确认关联并建档
              </button>
            </footer>
          </div>
        </Modal>
      )}
      {mobile && <button aria-label="收起菜单" className="veil" onClick={() => showNav(false)} />}
      <aside className="rail">
        <button className="brand" onClick={() => go(0)} aria-label="返回总览">
          <Logo />
        </button>
        <button className="space-btn" onClick={() => dialog('source')}>
          {readOnly ? <Database size={17} /> : <FlaskConical size={17} />}{' '}
          {trialView ? '本机试用' : team ? '团队空间' : readOnly ? '拓客库 · 只读' : '演示空间'}
          <ChevronsUpDown size={14} />
        </button>
        <nav>
          <div className="rail-label">工作空间</div>
          {pages.map((name, i) => {
            if (i >= 7 && !data.canManage) return null;
            if (i === 10 && !teamMode) return null;
            const Icon = pageIcons[i];
            return (
              <button className={tab === i ? 'selected' : ''} key={name} onClick={() => go(i)}>
                <Icon size={18} />
                {name}
                {i === 1 && todo.length > 0 && <span className="side-count">{todo.length}</span>}
                {i === 6 && actionCount > 0 && <span className="side-count">{actionCount}</span>}
                {i === 8 && inboundPool > 0 && <span className="side-count">{inboundPool}</span>}
                {i === 10 && !!team?.pendingLeads && <span className="side-count">{team.pendingLeads}</span>}
              </button>
            );
          })}
          <div className="rail-label second">快捷视图</div>
          {filters.slice(1, 4).map((f, i) => (
            <button key={f} onClick={() => go(2, f)} className={tab === 2 && filter === f ? 'selected' : ''}>
              <i style={{ background: ['#7664ec', '#ed8058', '#458ede'][i] }} />
              {f}
              <span className="side-count">{counts[i + 1]}</span>
            </button>
          ))}
        </nav>
        <div className="rail-footer">
          <button onClick={() => dialog('help')}>
            <CircleHelp size={18} /> 使用指南
          </button>
          <button onClick={() => dialog('identity')} className="person">
            <Avatar name={user} size={34} />
            <span>
              <b>{user}</b>
              <small>
                {owner ? '个人视图' : readOnly ? '全员只读' : !data.canManage ? '销售视图' : '团队管理视图'}
              </small>
            </span>
            <ChevronsUpDown size={15} />
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="iconbtn desktop" aria-label="切换侧栏" onClick={() => collapse(!collapsed)}>
            {collapsed ? <PanelLeft size={18} /> : <PanelLeftClose size={18} />}
          </button>
          <button className="iconbtn mobile" aria-label="打开菜单" onClick={() => showNav(true)}>
            <PanelLeft size={19} />
          </button>
          <span className="bread">
            工作空间
            <ChevronRight size={14} />
          </span>
          <b>{pages[tab]}</b>
          <button className="global" onClick={() => dialog('search')} aria-label="全局搜索">
            <Search size={16} />
            <span>搜索客户、联系人或商机</span>
            <kbd>Ctrl K</kbd>
          </button>
          <button className="iconbtn bell" aria-label="待办提醒" onClick={() => go(6)}>
            <Bell size={19} />
            {actionCount > 0 && <i />}
          </button>
          <button className="iconbtn account-mobile" aria-label="团队视图" onClick={() => dialog('identity')}>
            <Avatar name={user} size={29} />
          </button>
        </header>
        <main>
          {asSeller && (
            <div className="live-label">
              <UserRound size={16} />
              销售演示 · {previewAs}　仅显示本人客户和商机
              <button
                onClick={() => {
                  preview('');
                  pick('');
                  go(0);
                }}
              >
                返回主管视图
              </button>
            </div>
          )}
          {team && trialView && (
            <div className="live-label">
              <FlaskConical size={15} />
              <span>
                {data.user} · 脱敏副本　不发邮件，不自动回收
                {offline ? ' · 刷新失败' : ''}
              </span>
              <button onClick={() => void leaveTrial().catch(() => notify('退出未完成，请重试。'))}>
                退出账号
              </button>
            </div>
          )}
          {team && !trialView && (
            <div className="live-label live-production">
              <UsersRound size={15} />
              <span>
                正式 CRM · {data.user} · {data.canManage ? '主管（管理员）' : '销售'} {' · '}
                {data.emailEnabled ? '会议提醒已开启' : '会议提醒未开启'} {' · '}
                {team.partial
                  ? '邮箱同步未完成'
                  : team.sync
                    ? 'Ling 邮箱同步于 ' +
                      new Date(team.sync).toLocaleString('zh-CN', {
                        timeZone: 'Asia/Shanghai',
                      })
                    : '暂无同步记录'}
              </span>
              {team.staleSync && <span className="late">同步已超过 2 小时</span>}
              {offline && <span className="late">刷新失败，请重新连接</span>}
              {data.canManage && (
                <button disabled={syncing || saving} onClick={syncMail}>
                  {syncing ? '同步中…' : '同步邮箱'}
                </button>
              )}
              <button disabled={syncing} onClick={() => dialog('source')}>
                刷新 / 退出
              </button>
            </div>
          )}
          {live && (
            <div className="live-label">
              <Database size={15} />
              拓客库只读快照 ·{' '}
              {live.partial
                ? '邮箱同步未完成'
                : live.sync && Number.isFinite(Date.parse(live.sync))
                  ? '邮箱同步 ' + dateLabel(dayKey(new Date(live.sync))) + ' ' + clock(live.sync)
                  : '未记录邮箱同步时间'}
              <button onClick={() => dialog('source')}>切换 / 刷新</button>
            </div>
          )}
          <div className="heading">
            <div>
              <h1>{pages[tab]}</h1>
              {tab === 1 && <small>{shortDate}　·　北京时间</small>}
            </div>
            <div className="tools">
              {tab < 2 && data.canManage !== false && (
                <label className="combo">
                  <UsersRound size={16} />
                  {owner || '全部团队'} <ChevronDown size={14} />
                  <select aria-label="查看成员" value={owner} onChange={(e) => pick(e.target.value)}>
                    <option value="">全部团队</option>
                    {choices.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              )}
              {tab === 0 && (
                <label className="combo">
                  <CalendarDays size={16} />近 {days} 天
                  <ChevronDown size={14} />
                  <select aria-label="统计周期" value={days} onChange={(e) => setDays(+e.target.value)}>
                    {[7, 30, 60].map((d) => (
                      <option key={d} value={d}>
                        近 {d} 天
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {owner && tab >= 2 && tab < 7 && (
                <button className="btn" onClick={() => pick('')}>
                  {owner}
                  <X size={13} />
                </button>
              )}
              {teamMode && tab === 2 && (
                <button className="btn" onClick={() => setImporting(true)}>
                  <FileSpreadsheet size={16} />
                  批量导入
                </button>
              )}
              {!readOnly && tab < 6 && (
                <button className="btn primary" onClick={add}>
                  <Plus size={17} />
                  {['新建', '新建', '新建客户', '新建商机', '新建会议', '新建任务'][tab]}
                </button>
              )}
            </div>
          </div>
          <div key={rev} className="view">
            {teamMode && !full.customers.length && (tab === 0 || tab === 2) && (
              <div className="crm-start">
                <div>
                  <b>从第一家客户开始</b>
                  <p>
                    手动建档或导入 Excel。
                    {data.canManage
                      ? '自动拓客名单单独保留，确认转入后才会计入客户。'
                      : '只显示分配给你的客户。'}
                  </p>
                </div>
                <button className="btn" onClick={() => edit({ kind: 'customer' })}>
                  新建客户
                </button>
                {tab === 0 && (
                  <button className="btn" onClick={() => setImporting(true)}>
                    批量导入
                  </button>
                )}
                {data.canManage && (
                  <button className="btn" onClick={() => go(10)}>
                    待确认线索 <ArrowRight size={14} />
                  </button>
                )}
              </div>
            )}
            {tab === 0 ? (
              <Overview {...actions} days={days} />
            ) : tab === 1 ? (
              <Workbench {...actions} />
            ) : tab === 2 ? (
              <Accounts {...actions} filter={filter} setFilter={setFilter} />
            ) : tab === 3 ? (
              readOnly ? (
                <div className="sheet">
                  <Empty>
                    现有拓客库没有独立的商机金额和成交日期。
                    <button className="textlink" onClick={() => dialog('source')}>
                      切换到演示空间体验管道 <ArrowRight size={15} />
                    </button>
                  </Empty>
                </div>
              ) : (
                <Pipeline {...p} initialProduct={product} />
              )
            ) : tab === 4 ? (
              <Calendar {...p} customers={data.customers} />
            ) : tab === 5 ? (
              <TaskBoard
                p={{
                  ...p,
                  customers: data.customers.filter(
                    (c) =>
                      ids.has(c.id) || data.tasks?.some((t) => t.owner === owner && t.customerId === c.id),
                  ),
                }}
                edit={edit}
              />
            ) : tab === 6 ? (
              <Inbox
                p={p}
                items={items}
                edit={edit}
                outbox={team?.outbox || []}
                collab={team?.collab || []}
                complete={(r) => writeTeam([{ type: 'complete', id: r.id, value: true }])}
              />
            ) : tab === 8 && data.canManage ? (
              <Pool p={{ ...p, ...full }} submit={poolSubmit} />
            ) : tab === 9 && data.canManage ? (
              <TeamReport p={{ ...p, ...full }} />
            ) : tab === 10 && teamMode && data.canManage ? (
              <LeadReview key={team?.sync} data={full} initialDomain={lead} onDone={refreshWorkspace} />
            ) : (
              data.canManage && <Directory data={data} commit={commit} />
            )}
          </div>
          <div className="footnote">
            <button onClick={() => dialog('source')}>
              <CircleDot size={13} />
              {trialView
                ? '试用数据 · 仅保存在本机'
                : team
                  ? '团队数据 · 按权限访问'
                  : readOnly
                    ? '拓客库只读快照'
                    : '演示数据 · 仅保存在本机'}
            </button>
            <span>北京时间 · UTC+8</span>
          </div>
        </main>
      </div>

      {selectedCustomer && (
        <Detail
          key={selected}
          p={{
            ...p,
            ...full,
            readOnly: readOnly || publicIds.has(selected),
            form: edit,
            close: () => setSelected(''),
          }}
          c={selectedCustomer}
        />
      )}
      {releasing && <Release c={releasing} data={data} close={() => setRelease('')} submit={poolSubmit} />}
      {form?.kind === 'deal' ? (
        <DealEditor
          data={data}
          request={form}
          today={today}
          commit={commit}
          close={() => setForm(undefined)}
        />
      ) : (
        form && (
          <Editor
            request={form}
            data={data}
            owner={owner || data.user || owners[0]}
            p={{
              ...p,
              ...(form.customerId || form.id ? data : {}),
              form: edit,
              close: () => setForm(undefined),
            }}
            commit={commit}
          />
        )
      )}
      {popup && (
        <Modal
          title={
            {
              source: trialView ? '本机试用' : '切换工作空间',
              search: '全局搜索',
              new: '新建记录',
              help: '使用指南',
              identity: '切换成员视图',
              reset: '重置演示数据',
            }[popup]
          }
          close={() => dialog('')}
        >
          {popup === 'source' ? (
            <Space
              active={readOnly}
              change={source}
              reset={() => dialog('reset')}
              team={!!team}
              connect={connect}
              initialError={startError}
            />
          ) : popup === 'reset' ? (
            <div className="chooser">
              <p>将清除本机已修改的演示内容，恢复以今天为基准的样例。真实客户库不受影响。</p>
              <button
                className="btn primary"
                onClick={() => {
                  try {
                    localStorage.removeItem(key);
                  } catch {}
                  setDemo(demoWorkspace(seed(today), today));
                  source(null);
                  notify('已恢复演示数据');
                }}
              >
                确认重置
              </button>
            </div>
          ) : popup === 'search' ? (
            <div className="chooser searchbox">
              <input
                type="search"
                autoFocus
                placeholder="输入公司、联系人、邮箱、产品或商机"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (searchRows[0]) openCustomer(searchRows[0].id);
                    else if (searchDeals[0]) p.editDeal(searchDeals[0].id);
                  }
                }}
              />
              {searchDeals.map((d) => (
                <button key={d.id} onClick={() => p.editDeal(d.id)}>
                  <Handshake />
                  <span>
                    <b>{d.title}</b>
                    {d.stage} · {d.product}
                  </span>
                  <ChevronRight />
                </button>
              ))}
              {searchRows.map((c) => (
                <button key={c.id} onClick={() => openCustomer(c.id)}>
                  <Mark name={c.name} />
                  <span>
                    <b>{c.name}</b>
                    {c.contact || c.email} · {c.country}
                  </span>
                  <ChevronRight />
                </button>
              ))}
              {!searchRows.length && !searchDeals.length && <Empty>没有找到相关客户或商机</Empty>}
            </div>
          ) : popup === 'new' ? (
            <div className="chooser">
              <button onClick={() => edit({ kind: 'customer' })}>
                <UserRoundPlus />
                <span>
                  <b>新建客户</b>登记公司、联系方式与负责人
                </span>
                <ChevronRight />
              </button>
              <button onClick={() => p.editDeal()}>
                <Handshake />
                <span>
                  <b>新建商机</b>关联客户，预估金额与成交日期
                </span>
                <ChevronRight />
              </button>
              <button onClick={() => p.editMeeting()}>
                <CalendarPlus />
                <span>
                  <b>新建会议</b>对照客户当地时间安排会议
                </span>
                <ChevronRight />
              </button>
            </div>
          ) : popup === 'identity' ? (
            <div className="chooser searchbox">
              {!team && !live && (
                <>
                  <h3>演示角色</h3>
                  {asSeller && (
                    <button
                      onClick={() => {
                        preview('');
                        pick('');
                        go(0);
                      }}
                    >
                      <ShieldCheck size={16} />
                      返回主管视图
                    </button>
                  )}
                  {demo.members
                    ?.filter((m) => m.active && m.role === 'sales')
                    .map((m) => (
                      <button
                        key={m.login}
                        onClick={() => {
                          preview(m.name);
                          pick('');
                          go(0);
                        }}
                      >
                        <UserRound size={16} />
                        模拟销售 · {m.name}
                        {previewAs === m.name && <Check />}
                      </button>
                    ))}
                </>
              )}
              {team && self && !trialView && (
                <button
                  onClick={async () => {
                    if (await writeTeam([{ type: 'notify', id: self.login, value: !self.notify }]))
                      notify(self.notify ? '已关闭我的邮件提醒' : '已启用个人提醒偏好');
                  }}
                >
                  <Bell size={16} />
                  <span>
                    <b>我的邮件提醒 · {self.notify ? '已开启' : '已关闭'}</b>
                    {self.email} · {data.emailEnabled ? '仅供内部使用' : '团队邮件服务未启用'}
                  </span>
                  <strong>{self.notify ? '关闭' : '开启'}</strong>
                </button>
              )}
              <p>
                {data.canManage === false
                  ? '当前仅显示本人客户。其他成员邀请的协作事项见消息中心。'
                  : '按客户负责人查看工作量。此筛选不会改变登录身份或权限。'}
              </p>
              {data.canManage !== false &&
                ['', ...choices].map((name) => (
                  <button key={name} onClick={() => pick(name)}>
                    {name ? <UserRound /> : <UsersRound />}
                    <span>
                      <b>{name || '全部团队'}</b>
                      {data.customers.filter((c) => !name || c.owner === name).length} 家客户
                    </span>
                    {owner === name && <Check />}
                  </button>
                ))}
            </div>
          ) : (
            <div className="chooser tips">
              {teamMode && (
                <>
                  <h3>添加正式客户</h3>
                  <p>
                    进入「客户管理」新建客户或下载 Excel 模板批量导入，每次最多 100
                    家。系统会核对公司名、域名和邮箱。
                  </p>
                  {data.canManage && (
                    <p>
                      打开「待确认线索」，核实有效回复或历史归属后选择负责人，确认转入。只想暂时搁置可点「忽略」。
                    </p>
                  )}
                </>
              )}
              <h3>从待办开始</h3>
              <p>
                在「销售工作台」打开待我方回复的客户，查阅往来记录。实际回信后，点击「记录跟进」，写下下一步和跟进日期。
              </p>
              <h3>推进生意</h3>
              <p>
                在客户详情确认有效回复或明确询盘后点「转为商机」。管道按需求确认、演示试用、商务洽谈推进，结单时记录赢单或失单。
              </p>
              <h3>客户回收</h3>
              <p>
                在「客户管理 →
                待回收」核实记录，填写原因后移入公海。退订或拒绝请选「已停联」。主管可在「客户公海」分配给其他销售，在「团队业绩」查看各成员表现。
              </p>
              <h3>读懂总览</h3>
              <p>
                顶部指标和增长趋势使用所选周期，环比为此前等长时段。商机分布、待办和今日会议展示当前状态。会议显示北京时间和对应的客户当地时间。
              </p>
              <h3>数据范围</h3>
              <p>
                {trialView
                  ? '当前为本机隔离试用。客户和往来记录已脱敏，销售归属为模拟分配。只有退出并使用另一账号登录才会改变访问权限。'
                  : teamMode
                    ? '正式 CRM 只统计已建档客户。自动拓客名单独立保存，转入不会自动创建商机或发送开发信。'
                    : '演示空间仅在本机保存虚构数据，不会触发发信。现有拓客库通过官网授权只读查询，按建档或核验日期统计新增，回信按条数计，不含系统通知。成员视图仅用来筛选。'}
              </p>
              <button className="textlink" onClick={() => dialog('source')}>
                <Database size={16} />
                工作空间设置 <ExternalLink size={14} />
              </button>
            </div>
          )}
        </Modal>
      )}
      {saving && (
        <Modal title="保存中" close={() => {}}>
          <div className="chooser">正在提交团队数据…</div>
        </Modal>
      )}
      {failure && (
        <Modal title="暂未保存" close={() => setFailure('')}>
          <div className="chooser">
            <p role="alert">{failure}</p>
            <button onClick={() => setFailure('')}>返回检查</button>
          </div>
        </Modal>
      )}
      {toast && !selectedCustomer && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
        </div>
      )}
    </div>
  );
}
