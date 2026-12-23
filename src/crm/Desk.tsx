import { useState, type FormEvent } from 'react';
import {
  CalendarClock,
  ChevronRight,
  CheckCircle2,
  ArrowRightLeft,
  BellRing,
  Mail,
  ListChecks,
  UserPlus,
  ShieldCheck,
  Circle,
  Send,
  UsersRound,
} from 'lucide-react';
import { Avatar, Empty, Modal, Mark } from './Shared';
import { dayKey, clock, type Member, type Props, type Data } from './model';
import { type Commit, type FormRequest } from './Record';
import { type AlertItem } from './operations';
import './desk.css';
import { trialView } from './trial';

export type Delivery = {
  ref: string;
  kind: string;
  state: string;
  recipient: string;
  updated_ms: number;
  due_ms: number;
};
type DeskProps = {
  p: Props;
  edit: (f: FormRequest) => void;
  items: AlertItem[];
  outbox: Delivery[];
  collab: SharedItem[];
  complete: (row: SharedItem) => void;
};
export type SharedItem = {
  id: string;
  type: 'tasks' | 'meetings';
  customerId: string;
  company: string;
  title: string;
  start?: string;
  due?: string;
  place?: string;
  status?: string;
  canComplete: boolean;
};
const states: Record<string, string> = {
  scheduled: '已排期',
  accepted: '服务已接收',
  dispatch: '发送中',
  retry: '等待重试',
  unknown: '结果待核实',
  attention: '需处理',
  cancel_retry: '撤回重试中',
};
const kinds: Record<string, string> = {
  confirm: '会议确认',
  cancel: '取消通知',
  'before-1440': '会前一天',
  'before-30': '会前半小时',
  digest: '每日摘要',
  assignment: '分配客户',
  reply: '客户回信',
};
const sharedDate = (r: SharedItem) => (r.start ? dayKey(new Date(r.start)) + ' ' + clock(r.start) : r.due);
export function Inbox({ items, p, edit, outbox, collab, complete }: DeskProps) {
  const [filter, pick] = useState('全部');
  const groups = ['全部', '待回复', '跟进', '会议', '报价', '待分配', '邮件'];
  const list = items.filter((r) => filter === '全部' || filter === r.kind);
  const [focus, setFocus] = useState<SharedItem>();
  const open = (a: AlertItem) =>
    a.meeting
      ? p.editMeeting(a.meeting.id)
      : a.task
        ? edit({ kind: 'task', customerId: a.c.id, id: a.task.id })
        : a.dealId
          ? p.editDeal(a.dealId)
          : p.openCustomer(a.c.id);
  return (
    <div className="desk">
      {collab.length > 0 && (
        <section>
          <header>
            <UsersRound size={17} />
            <b>邀请我协作</b>
            <small>仅共享相关事项</small>
          </header>
          {collab.map((row) => (
            <button key={row.id} className="desk-row" onClick={() => setFocus(row)}>
              <CalendarClock size={18} />
              <span>
                <b>{row.title}</b>
                <small>
                  {row.company} · {row.status || '协作任务'}
                </small>
              </span>
              <time>{sharedDate(row)}</time>
              <ChevronRight size={16} />
            </button>
          ))}
        </section>
      )}
      {focus && (
        <Modal title="我的协作事项" close={() => setFocus(undefined)}>
          <div className="chooser">
            <h3>{focus.title}</h3>
            <p>
              {focus.company} · {sharedDate(focus)} 北京时间
            </p>
            <p>{focus.place || focus.status}</p>
            {focus.canComplete && (
              <button
                className="btn primary"
                onClick={() => {
                  complete(focus);
                  setFocus(undefined);
                }}
              >
                标为已完成
              </button>
            )}
          </div>
        </Modal>
      )}
      <section>
        <div className="desk-tabs">
          {groups.map((g) => (
            <button key={g} aria-pressed={filter === g} onClick={() => pick(g)}>
              {g} <small>{g === '全部' ? items.length : items.filter((a) => a.kind === g).length}</small>
            </button>
          ))}
        </div>
        {list.map((r, i) => (
          <button className="desk-row" key={i} onClick={() => open(r)}>
            <span className={'crm-status ' + ['purple', 'blue', 'amber', 'gray', 'gray'][r.priority]}>
              {r.kind}
            </span>
            <span>
              <b>{r.c.name}</b>
              <small>{r.title}</small>
            </span>
            {r.due && (
              <time className={r.due < p.today ? 'late' : ''}>{r.due === p.today ? '今天' : r.due}</time>
            )}
            <Avatar name={r.owner} />
            <ChevronRight size={15} />
          </button>
        ))}
        {!list.length && <Empty>当前没有需要处理的提醒</Empty>}
      </section>
      {p.canManage && (
        <section>
          <header>
            <Send size={16} />
            <b>通知邮件</b>
            <small>
              {!p.team ? '演示空间不发信' : p.emailEnabled ? '服务接收后仍可能退信' : '服务未启用'}
            </small>
          </header>
          {!outbox.length ? (
            <p>确认会议并启用邮件服务后，可在这里核对提醒排期和发送结果。</p>
          ) : (
            outbox.map((r, i) => (
              <div className="desk-row" key={i}>
                <Mail size={16} />
                <span>
                  <b>
                    {kinds[r.kind] || r.kind}　{p.meetings.find((m) => m.id === r.ref)?.title}
                  </b>
                  <small>{r.recipient}</small>
                </span>
                <time>
                  {new Date(r.due_ms || r.updated_ms).toLocaleString('zh-CN', {
                    timeZone: 'Asia/Shanghai',
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                </time>
                <b className={['accepted', 'scheduled'].includes(r.state) ? '' : 'late'}>
                  {states[r.state] || r.state}
                </b>
              </div>
            ))
          )}
        </section>
      )}
    </div>
  );
}
export function TaskBoard({ p, edit }: { p: Props; edit: (f: FormRequest) => void }) {
  const [filter, pick] = useState('未完成');
  const client = new Map(p.customers.map((c) => [c.id, c]));
  const tasks = (p.tasks || [])
    .filter((t) => client.get(t.customerId)?.status !== '已停联')
    .sort((a, b) => a.due.localeCompare(b.due));
  const filters = ['未完成', '已逾期', '今天', '后续', '已完成'];
  const rows = (name: string) =>
    tasks.filter((t) =>
      t.done
        ? name === '已完成'
        : name === '未完成' || (t.due < p.today ? '已逾期' : t.due === p.today ? '今天' : '后续') === name,
    );
  return (
    <div className="desk">
      <section>
        <div className="desk-tabs">
          {filters.map((g) => (
            <button key={g} aria-pressed={filter === g} onClick={() => pick(g)}>
              {g} <small>{rows(g).length}</small>
            </button>
          ))}
        </div>
        {rows(filter).map((t) => {
          const c = client.get(t.customerId);
          return (
            <div className="desk-row" key={t.id}>
              {t.done ? (
                <CheckCircle2 size={17} color="#07917a" />
              ) : (
                <Circle size={16} color={t.due < p.today ? '#c14125' : '#abb3c5'} />
              )}
              <button
                className="desk-text"
                onClick={() => edit({ kind: 'task', customerId: t.customerId, id: t.id })}
              >
                <b>{t.title}</b>
                <small>
                  {c?.name}
                  {t.result && ' · ' + t.result}
                </small>
              </button>
              <time className={!t.done && t.due < p.today ? 'late' : ''}>
                {t.due === p.today ? '今天' : t.due}
              </time>
              <Avatar name={t.owner} />
              <button
                className="iconbtn"
                aria-label={'查看客户 ' + c?.name}
                onClick={() => p.openCustomer(t.customerId)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          );
        })}
        {!rows(filter).length && <Empty>这里暂时没有任务</Empty>}
      </section>
      <section>
        <header>
          <ListChecks size={17} />
          <b>客户跟进计划</b>
          <small>来自客户档案的下一步</small>
        </header>
        {p.customers
          .filter((c) => c.next && c.due && c.status !== '已停联')
          .sort((a, b) => a.due.localeCompare(b.due))
          .map((c) => (
            <button key={c.id} className="desk-row" onClick={() => p.openCustomer(c.id)}>
              <Mark name={c.name} />
              <span>
                <b>{c.next}</b>
                <small>{c.name}</small>
              </span>
              <time className={c.due < p.today ? 'late' : ''}>{c.due}</time>
              <Avatar name={c.owner} />
              <ChevronRight size={15} />
            </button>
          ))}
        {!p.customers.some((c) => c.next && c.due && c.status !== '已停联') && (
          <Empty>记录跟进时可安排下一步</Empty>
        )}
      </section>
    </div>
  );
}

// Two separate chunks keep the 18-digit identifier out of JS number conversions.
function newMemberId(members: Member[]) {
  for (let attempt = 0; attempt < 32; attempt++) {
    const [a, b] = crypto.getRandomValues(new Uint32Array(2));
    if (a >= 4_000_000_000 || b >= 4_000_000_000 || a % 1_000_000_000 < 100_000_000) continue;
    const id = String(a % 1_000_000_000) + String(b % 1_000_000_000).padStart(9, '0');
    if (!members.some((m) => m.login === id)) return id;
  }
  return '';
}

export function Directory({ data, commit }: { data: Data; commit: Commit }) {
  const members = data.members || [];
  const live = !!data.team && !trialView;
  const [person, set] = useState<Member>(),
    [error, warn] = useState('');
  const [from, source] = useState<string>(),
    [to, dest] = useState('');
  const [selected, select] = useState<string[]>([]);
  const clients = data.customers.filter((c) => c.owner === from);
  const self = live && !!person?.login && person.name === data.user;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!person || trialView) return;
    const fd = new FormData(e.currentTarget),
      field = (k: string) => String(fd.get(k) || '').trim();
    const member: Member = {
      name: person.login ? person.name : field('name'),
      email: self ? person.email : field('email').toLowerCase(),
      role: self ? person.role : (field('role') as Member['role']),
      login: person.login || newMemberId(members),
      notify: person.role !== 'operations' && fd.has('notify'),
      active: self || fd.has('active'),
    };
    if (!member.name) return warn('请填写员工姓名。');
    if (!member.login) return warn('无法生成成员编号，请重试。');
    if (live && !/^[^@\s]+@nexbodyfit\.com$/i.test(member.email))
      return warn('请使用 @nexbodyfit.com 企业邮箱。');
    if (
      members.some(
        (m) =>
          m.login !== person.login &&
          (m.name.toLowerCase() === member.name.toLowerCase() ||
            m.email.toLowerCase() === member.email.toLowerCase()),
      )
    )
      return warn('姓名或邮箱已被使用。');
    if (
      person.login &&
      person.active &&
      (!member.active || member.role === 'operations') &&
      (data.customers.some((c) => c.owner === member.name) ||
        data.tasks?.some((t) => !t.done && t.owner === member.name) ||
        data.meetings.some(
          (m) =>
            Date.parse(m.start) > Date.now() &&
            ['已确认', '邀约中'].includes(m.status) &&
            (m.owner === member.name || m.attendees?.includes(member.name)),
        ))
    )
      return warn('请先转交客户、未完成任务与未来会议。');
    if (
      !members.some((m) => m.login !== person.login && m.role === 'admin' && m.active) &&
      !(member.active && member.role === 'admin')
    )
      return warn('至少保留一位主管。');
    if (
      (await commit(
        {
          ...data,
          members: person.login
            ? members.map((m) => (m.login === person.login ? member : m))
            : [...members, member],
        },
        live && !member.active ? '已保存，账号未启用' : '成员信息已保存',
      )) !== false
    )
      set(undefined);
  }
  async function transfer() {
    if (!to || !selected.length) return;
    const at = new Date().toISOString();
    if (
      (await commit(
        {
          ...data,
          customers: data.customers.map((c) =>
            selected.includes(c.id)
              ? {
                  ...c,
                  owner: to,
                  history: [{ at, kind: '客户转交', text: (from || '未分配') + ' → ' + to }, ...c.history],
                }
              : c,
          ),
        },
        '已转交 ' + selected.length + ' 家客户',
      )) !== false
    )
      source(undefined);
  }
  const allOwners = [
    ...new Set([
      '',
      ...members.filter((m) => m.role !== 'operations').map((m) => m.name),
      ...data.customers.map((c) => c.owner),
    ]),
  ];
  function start(name: string) {
    source(name);
    dest('');
    select([]);
  }
  return (
    <div className="desk">
      <section>
        <header>
          <ShieldCheck size={18} />
          <b>团队成员</b>
          <small>{members.filter((m) => m.active).length} 人在用</small>
          <button className="btn" onClick={() => start('')}>
            <ArrowRightLeft size={15} />
            批量转交
          </button>
          {!trialView && (
            <button
              className="btn primary"
              onClick={() => {
                warn('');
                set({ login: '', name: '', role: 'sales', email: '', active: true, notify: live });
              }}
            >
              <UserPlus size={15} />
              添加成员
            </button>
          )}
        </header>
        {trialView && <p>试用账号及角色固定。可通过「批量转交」验证销售名下的客户如何随归属变化。</p>}
        {live && (
          <p>
            点击「添加成员」登记企业邮箱。启用后，员工可用该邮箱接收验证码登录。点击成员可调整权限和提醒。
          </p>
        )}
        {members.map((m) => (
          <button
            className="desk-row"
            key={m.login}
            disabled={!!trialView}
            onClick={() => {
              warn('');
              set(m);
            }}
          >
            <Avatar name={m.name} size={36} />
            <span>
              <b>
                {m.name}　{{ admin: '主管', sales: '销售', operations: '运营' }[m.role]}
                {!m.active ? ' · 未启用' : live && data.user === m.name ? ' · 我' : ''}
              </b>
              <small>{m.email}</small>
            </span>
            <time>
              {m.role === 'operations'
                ? '仅维护资料'
                : data.customers.filter((c) => c.owner === m.name).length + ' 家客户'}
            </time>
            <strong className={'crm-status ' + (m.active && m.notify ? 'green' : 'gray')}>
              {m.active && m.notify ? '提醒已开' : '提醒关闭'}
            </strong>
            {!trialView && <ChevronRight size={15} />}
          </button>
        ))}
      </section>
      <section>
        <header>
          <BellRing size={17} />
          <b>会议邮件提醒</b>
          <small>
            {!data.team ? '演示空间 · 不发送邮件' : data.emailEnabled ? '邮件服务已启用' : '邮件服务未启用'}
          </small>
        </header>
        <p>会议默认提醒负责人，可加选内部同事。只向已开启提醒的在职成员发送，不发给客户。</p>
        <p>会议确认后，可提前 24 小时或 30 分钟提醒。前往「消息中心 → 通知邮件」查看排期和发送结果。</p>
        <p>
          客户跟进提醒仅在站内显示。S 级 3 天、A 级 7 天、B 级 15 天、C 级 30
          天。已约定下次跟进的客户按约定日期提醒。
        </p>
      </section>
      {person && (
        <Modal title={person.login ? '编辑成员' : '添加成员'} close={() => set(undefined)}>
          <form className="editor" onSubmit={save}>
            <label>
              姓名
              <input
                name="name"
                defaultValue={person.name}
                readOnly={!!person.login}
                required
                maxLength={100}
              />
            </label>
            <label>
              角色
              <select
                name="role"
                value={person.role}
                disabled={self}
                onChange={(e) => set({ ...person, role: e.target.value as Member['role'] })}
              >
                <option value="sales">销售</option>
                <option value="operations">运营</option>
                <option value="admin">主管（管理员）</option>
              </select>
            </label>
            <label className="wide">
              {live && person.role !== 'operations' ? '企业邮箱（登录和接收提醒）' : '企业邮箱'}
              <input
                type="email"
                name="email"
                required
                maxLength={120}
                readOnly={self}
                defaultValue={person.email}
                placeholder={live ? 'name@nexbodyfit.com' : 'name@nexbody.example'}
              />
            </label>
            <div className="wide tickrow">
              <label>
                <input type="checkbox" name="active" defaultChecked={person.active} disabled={self} />
                启用账号
              </label>
              {person.role !== 'operations' && (
                <label>
                  <input type="checkbox" name="notify" defaultChecked={person.notify} />
                  会议邮件提醒
                </label>
              )}
            </div>
            <p className="wide zone-note">
              主管可管理全组客户和成员。销售仅能查看本人客户及受邀协作事项。
              运营可录入、导入和维护客户基础资料，不能查看跟进、商机或会议。
              {live && !self && '暂不开放登录时，取消勾选「启用账号」。保存后可随时启用。'}
              {self && '本人不能更改自己的登录邮箱或角色，也不能停用自己的账号。'}
            </p>
            {error && (
              <p className="wide late" role="alert">
                {error}
              </p>
            )}
            <footer className="wide">
              <small>{live ? '姓名建档后固定，请核对邮箱归属' : '演示成员仅保存在本机'}</small>
              <button className="btn primary">保存</button>
            </footer>
          </form>
        </Modal>
      )}
      {from !== undefined && (
        <Modal title="批量转交客户" close={() => source(undefined)}>
          <div className="editor">
            <label>
              原负责人
              <select value={from} onChange={(e) => start(e.target.value)}>
                {allOwners.map((n) => (
                  <option value={n} key={n}>
                    {n || '未分配'}
                  </option>
                ))}
              </select>
            </label>
            <label>
              转交给
              <select value={to} onChange={(e) => dest(e.target.value)}>
                <option value="">选择接收人</option>
                {members
                  .filter((m) => m.active && m.role !== 'operations' && m.name !== from)
                  .map((m) => (
                    <option key={m.name}>{m.name}</option>
                  ))}
              </select>
            </label>
            <div className="wide tickrow">
              <label>
                <input
                  type="checkbox"
                  checked={!!clients.length && selected.length === clients.length}
                  onChange={(e) => select(e.target.checked ? clients.map((c) => c.id) : [])}
                />
                全选 {clients.length} 家
              </label>
            </div>
            <div className="wide transfer-list">
              {clients.map((c) => (
                <div className="tickrow" key={c.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selected.includes(c.id)}
                      onChange={(e) =>
                        select(e.target.checked ? [...selected, c.id] : selected.filter((id) => id !== c.id))
                      }
                    />
                    {c.name}
                  </label>
                </div>
              ))}
            </div>
            <p className="wide zone-note">
              原负责人名下的未完成任务和未来会议同步转交。已完成记录和另行指定的协作者保留。
            </p>
            <footer className="wide">
              <small>已选 {selected.length} 家</small>
              <button className="btn primary" disabled={!to || !selected.length} onClick={transfer}>
                确认转交
              </button>
            </footer>
          </div>
        </Modal>
      )}
    </div>
  );
}
