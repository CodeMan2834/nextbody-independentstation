import { useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  CalendarPlus,
  CircleCheck,
  ListPlus,
  ChevronRight,
  Handshake,
  History,
  MessageSquarePlus,
  Pencil,
  Plus,
  UserRoundCheck,
} from 'lucide-react';
import { Avatar, Mark, Modal, Status, Empty, dueLabel } from './Shared';
import {
  type Props,
  type Customer,
  type Data,
  type Stage,
  type Meeting,
  clock,
  dayKey,
  shift,
} from './model';
import { CustomerFields, OwnerField } from './CustomerFields';
import { TaskEditor } from './TaskEditor';
import { MeetingDelivery } from './MeetingDelivery';
import { conflictMessage, contactList, customerFromForm, productList } from './customer';
import { money } from './Commercial';
import './record.css';
import { CycleLine } from './Pool';
export type FormRequest = {
  kind: 'customer' | 'follow' | 'deal' | 'meeting' | 'task';
  id?: string;
  customerId?: string;
  day?: string;
  stage?: Stage;
};
export type Commit = (data: Data, message: string, id?: string) => Promise<boolean>;
type View = Props & { form: (f: FormRequest) => void; close: () => void };
export function addLog(data: Data, id: string, kind: string, text: string): Data {
  const at = new Date().toISOString();
  return {
    ...data,
    customers: data.customers.map((c) =>
      c.id !== id ? c : { ...c, history: [{ at, kind, text }, ...c.history] },
    ),
  };
}
function zoned(start: string, zone: string) {
  const t = new Date(start);
  return zone && Number.isFinite(t.valueOf())
    ? t.toLocaleDateString('sv-SE', { timeZone: zone }) + ' ' + clock(start, zone) + ' · ' + zone
    : '时区待确认';
}
export function Detail({ p, c }: { p: View; c: Customer }) {
  const [section, setSection] = useState('全部动态');
  const deals = p.deals.filter((d) => d.customerId === c.id),
    meetings = p.meetings.filter((m) => m.customerId === c.id).sort((a, b) => b.start.localeCompare(a.start));
  const canEdit = !p.readOnly && c.status !== '已停联';
  const contacts = contactList(c);
  const tasks = (p.tasks || [])
    .filter((t) => t.customerId === c.id)
    .sort((a, b) => Number(a.done) - Number(b.done) || a.due.localeCompare(b.due));
  const tabs: [string, number][] = [
    ['全部动态', 0],
    ['联系人', contacts.length],
  ];
  if (!p.readOnly || c.pool?.state === 'public') tabs.push(['任务', tasks.length], ['商机', deals.length]);
  tabs.push(['会议', meetings.length]);
  const upcoming = meetings
    .filter((m) => ['邀约中', '已确认'].includes(m.status) && dayKey(new Date(m.start)) >= p.today)
    .at(-1);
  return (
    <Modal title="客户详情" close={p.close} panel>
      <div className="record">
        <header>
          <Mark name={c.name} size={48} />
          <div>
            <h2>{c.name}</h2>
            <small>
              {[c.country, c.city, c.type, ...productList(c), c.source].filter(Boolean).join('  ·  ')}
            </small>
          </div>
          <Status value={c.status} />
        </header>
        <div className="account-signals">
          <b>{c.grade && c.grade !== '未评级' ? c.grade + ' 级客户' : '未评级'}</b>
          <span>{c.intent && c.intent !== '未知' ? c.intent + '意向' : '意向未知'}</span>
          {c.tags?.map((tag) => (
            <span key={tag}>{tag}</span>
          ))}
        </div>
        <div className="owner-row">
          <Avatar name={c.owner} />
          {c.pool?.state === 'public' ? '客户公海 · 原负责人 ' + c.pool.priorOwner : c.owner || '未分配'}
          {!p.readOnly && (
            <button className="textlink" onClick={() => p.form({ kind: 'customer', customerId: c.id })}>
              <Pencil size={14} /> {p.canManage === false ? '编辑资料' : '编辑资料 / 转交'}
            </button>
          )}
        </div>
        {canEdit && (
          <div className="record-actions">
            <button className="btn primary" onClick={() => p.form({ kind: 'follow', customerId: c.id })}>
              <MessageSquarePlus size={16} />
              记录跟进
            </button>
            <button className="btn" onClick={() => p.form({ kind: 'task', customerId: c.id })}>
              <ListPlus size={16} /> 新建任务
            </button>
            <button className="btn" onClick={() => p.editMeeting(undefined, undefined, c.id)}>
              <CalendarPlus size={16} />
              安排会议
            </button>
            <button className="btn" onClick={() => p.editDeal(undefined, c.id)}>
              <Plus size={16} />
              {deals.length ? '新建商机' : '转为商机'}
            </button>
          </div>
        )}
        {c.status === '已停联' ? (
          <div className="callout">该客户已停联，请勿再次联系。{c.stopReason && <p>{c.stopReason}</p>}</div>
        ) : (
          <div className="callout">
            <b>下一步</b>
            <span className={c.due && c.due < p.today ? 'late' : ''}>
              {dueLabel(c, p.today)} {c.due && c.due < p.today ? c.due : ''}
            </span>
            <p>{c.next || '待安排跟进'}</p>
            {upcoming && c.pool?.state !== 'public' && (
              <button onClick={() => p.editMeeting(upcoming.id)}>
                会议 · {dayKey(new Date(upcoming.start))} {clock(upcoming.start)}　{upcoming.title}{' '}
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>
        )}
        {canEdit && <CycleLine p={p} c={c} />}
        {canEdit && c.meetingHint && (
          <div className="meeting-suggestion">
            <b>邮件中可能有会议邀约</b>
            <p>{c.meetingHint}</p>
            <button className="textlink" onClick={() => p.editMeeting(undefined, undefined, c.id)}>
              核对并安排会议 <ArrowUpRight size={14} />
            </button>
          </div>
        )}
        <dl>
          {[
            ...(c.domain ? [['官网', c.domain]] : []),
            ...(c.scale ? [['公司规模', c.scale]] : []),
            ['联系人', c.contact],
            ['邮箱', c.email],
            ['电话', c.phone],
            ['当地时间', c.zone ? clock(new Date().toISOString(), c.zone) + ' · ' + c.zone : ''],
            ['建档 / 核验', c.created],
          ].map(([l, v]) => (
            <div key={l}>
              <dt>{l}</dt>
              <dd>{v || '—'}</dd>
            </div>
          ))}
        </dl>
        {c.requirements && (
          <p className="brief">
            <b>采购与合作需求　</b>
            {c.requirements}
          </p>
        )}
        {c.summary && <p className="brief">{c.summary}</p>}
        <div className="record-tabs">
          {tabs.map(([name, count]) => (
            <button className={section === name ? 'active' : ''} key={name} onClick={() => setSection(name)}>
              {name}
              {name === '全部动态' ? '' : ' ' + count}
            </button>
          ))}
        </div>
        {section === '全部动态' ? (
          c.history.length ? (
            <div className="history">
              {c.history.map((l, i) => (
                <div key={i}>
                  <History size={16} />
                  <b>{l.kind}</b>
                  <time>
                    {dayKey(new Date(l.at))} {clock(l.at)}
                  </time>
                  <p>{l.text}</p>
                </div>
              ))}
            </div>
          ) : (
            <Empty>暂无往来记录</Empty>
          )
        ) : section === '联系人' ? (
          contacts.length ? (
            contacts.map((person, index) => (
              <section key={index} className="person-card">
                <header>
                  <Avatar name={person.name} />
                  <b>{person.name || '姓名待补充'}</b>
                  {index === 0 && <small>主要联系人</small>}
                </header>
                <dl>
                  {[
                    ['职位', person.title],
                    ['决策角色', person.role],
                    ['邮箱', person.email],
                    ['电话', person.phone],
                    ['WhatsApp', person.whatsapp],
                    ['LinkedIn', person.linkedin],
                  ]
                    .filter(([, value]) => value)
                    .map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                </dl>
              </section>
            ))
          ) : (
            <Empty>暂无联系人，编辑客户资料即可添加</Empty>
          )
        ) : section === '任务' ? (
          tasks.length ? (
            tasks.map((t) => (
              <button
                className="related"
                key={t.id}
                disabled={!canEdit}
                onClick={() => p.form({ kind: 'task', id: t.id, customerId: c.id })}
              >
                {t.done ? <CircleCheck size={17} /> : <ListPlus size={17} />}
                <span>
                  {t.title}
                  <small>
                    {[t.owner, t.due, deals.find((d) => d.id === t.dealId)?.title]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                  {t.result && <small>{t.result}</small>}
                </span>
                <b className={!t.done && t.due < p.today ? 'late' : ''}>
                  {t.done ? '已完成' : t.due < p.today ? '已逾期' : '待办'}
                </b>
                <ChevronRight size={15} />
              </button>
            ))
          ) : (
            <Empty>暂无独立任务</Empty>
          )
        ) : section === '商机' ? (
          deals.length ? (
            deals.map((d) => (
              <button className="related" key={d.id} disabled={!canEdit} onClick={() => p.editDeal(d.id)}>
                <Handshake size={18} />
                <span>
                  {d.title}
                  <small>
                    {[
                      d.stage,
                      d.product,
                      d.quantity && d.quantity + ' 台',
                      d.quoteVersion,
                      d.validUntil && '有效至 ' + d.validUntil,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                <b>{money(d)}</b>
                <ChevronRight size={15} />
              </button>
            ))
          ) : (
            <Empty>暂无商机</Empty>
          )
        ) : meetings.length ? (
          meetings.map((m) => (
            <button
              className="related"
              key={m.id}
              disabled={c.pool?.state === 'public' || (!canEdit && !p.readOnly)}
              onClick={() => p.editMeeting(m.id)}
            >
              <CalendarPlus size={18} />
              <span>
                {m.title}
                <small>
                  {dayKey(new Date(m.start))} {clock(m.start)} · {m.status} · {m.owner || c.owner || '未分配'}
                </small>
              </span>
              <ChevronRight size={15} />
            </button>
          ))
        ) : (
          <Empty>暂无会议</Empty>
        )}
      </div>
    </Modal>
  );
}
const options = (list: readonly string[]) =>
  list.map((s) => (
    <option key={s} value={s}>
      {s || '未分配'}
    </option>
  ));
const uid = () => crypto.randomUUID();
function store<T extends { id: string }>(items: T[], t: T) {
  return items.some((i) => i.id === t.id) ? items.map((i) => (i.id === t.id ? t : i)) : [t, ...items];
}
export function Editor({
  p,
  request: r,
  data,
  commit,
  owner,
}: {
  p: View;
  request: FormRequest;
  data: Data;
  commit: Commit;
  owner: string;
}) {
  const { today } = p;
  const existingMeeting = r.kind === 'meeting' ? data.meetings.find((m) => m.id === r.id) : undefined;
  const [cid, setId] = useState(r.customerId || existingMeeting?.customerId || '');
  const [error, setError] = useState('');
  const [date, setDate] = useState(
    existingMeeting
      ? dayKey(new Date(existingMeeting.start)) + 'T' + clock(existingMeeting.start)
      : (r.day || today) + 'T15:00',
  );
  const [status, setStatus] = useState(existingMeeting?.status || '邀约中');
  const [stopped, setStop] = useState(false);
  const c = data.customers.find((c) => c.id === cid);
  const title =
    r.kind === 'customer'
      ? c
        ? '编辑客户'
        : '新建客户'
      : r.kind === 'follow'
        ? '记录跟进'
        : p.readOnly
          ? '会议详情'
          : r.id
            ? '编辑会议'
            : '新建会议';
  const start = new Date(date + ':00+08:00');
  const [length, setLength] = useState(existingMeeting?.minutes || 30);
  const [assignee, pickAssignee] = useState(existingMeeting?.owner || '');
  const [offsets, setOffsets] = useState(existingMeeting?.reminders || [1440, 30]);
  const lead = assignee || c?.owner || '';
  const conflict =
    r.kind === 'meeting' &&
    ['已确认', '邀约中'].includes(status) &&
    lead &&
    data.meetings.find(
      (m) =>
        m.id !== r.id &&
        ['已确认', '邀约中'].includes(m.status) &&
        Date.parse(m.start) < start.getTime() + length * 60000 &&
        Date.parse(m.start) + m.minutes * 60000 > start.getTime() &&
        ((m.owner || data.customers.find((candidate) => candidate.id === m.customerId)?.owner) === lead ||
          m.attendees?.includes(lead)),
    );

  if (r.kind === 'deal') return null;
  if (r.kind === 'task') {
    if (p.readOnly) return null;
    return (
      <TaskEditor
        request={r}
        data={data}
        today={today}
        owner={owner}
        close={p.close}
        save={(item, remove) => {
          const previous = data.tasks?.find((task) => task.id === item.id);
          const tasks = remove
            ? (data.tasks || []).filter((t) => t.id !== item.id)
            : store(data.tasks || [], item);
          const action = remove
            ? '删除任务'
            : !previous
              ? '新增任务'
              : previous.done === item.done
                ? '更新任务'
                : item.done
                  ? '完成任务'
                  : '重开任务';
          commit(
            addLog(
              { ...data, tasks },
              item.customerId,
              action,
              [item.title, item.owner, item.due, item.result].filter(Boolean).join(' · '),
            ),
            remove ? '任务已删除' : '任务已保存',
          );
        }}
      />
    );
  }
  if (p.readOnly && existingMeeting) {
    return (
      <Modal title={title} close={p.close}>
        <div className="record">
          <h2>{existingMeeting.title}</h2>
          <p>
            {existingMeeting.status} · {existingMeeting.mode}
          </p>
          <p>北京时间　{date.replace('T', ' ')}</p>
          <p>客户时间　{zoned(existingMeeting.start, c?.zone || '')}</p>
          <p>{existingMeeting.note || '暂无备注'}</p>
          <button className="btn" onClick={() => p.openCustomer(cid)}>
            查看客户
          </button>
        </div>
      </Modal>
    );
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (p.readOnly) return;
    const fd = new FormData(e.currentTarget),
      v = (key: string) => String(fd.get(key) || '').trim();
    if (r.kind === 'customer') {
      if (!v('name') || !v('country') || !v('type')) return setError('请补充公司、地区和客户类型。');
      const item = customerFromForm(fd, c, today, data.user || owner);
      if (!data.canManage)
        item.approvedEmails = c?.approvedEmails?.filter((email) =>
          item.contacts?.some((p) => p.email.toLowerCase() === email),
        );
      if (v('domain') && !item.domain) return setError('请填写有效的公司官网域名。');
      const duplicate = conflictMessage(item, data.customers);
      if (duplicate) return setError(duplicate);
      const info = c
        ? [
            c.owner !== item.owner && (c.owner || '未分配') + ' → ' + (item.owner || '未分配'),
            (c.grade || '未评级') !== item.grade && '等级 ' + (c.grade || '未评级') + ' → ' + item.grade,
            (c.intent || '未知') !== item.intent && '意向 ' + (c.intent || '未知') + ' → ' + item.intent,
          ]
            .filter(Boolean)
            .join(' · ') || '更新了客户档案'
        : '录入客户 · ' + item.source;
      commit(
        addLog(
          { ...data, customers: store(data.customers, item) },
          item.id,
          c ? '资料变更' : '新建客户',
          info,
        ),
        '客户资料已保存',
        item.id,
      );
      return;
    }
    if (!c) return setError('请先选择关联客户。');
    if (r.kind === 'follow') {
      if (!v('text') || (!stopped && !v('next'))) return setError('请填写跟进内容和下一步。');
      if (c.status === '已停联') return setError('已停联的客户不能继续跟进。');
      if (stopped && !v('stopReason')) return setError('请记录停联原因。');
      const item = {
        ...c,
        owner: data.canManage === false ? c.owner : v('owner'),
        status: v('status'),
        due: v('due'),
        next: v('next'),
        stopReason: v('stopReason'),
      };
      commit(
        addLog(
          { ...data, customers: store(data.customers, item) },
          cid,
          v('kind'),
          (v('contactLabel') ? v('contactLabel') + ' · ' : '') +
            v('text') +
            (c.owner !== item.owner ? ' · 交给 ' + item.owner : '') +
            (stopped ? ' · 已停联 · ' + item.stopReason : '\n下一步 · ' + item.due + ' ' + item.next),
        ),
        '跟进记录已保存',
      );
      return;
    }
    if (!v('title')) return setError('请填写名称。');
    const meeting: Meeting = {
      id: r.id || uid(),
      customerId: cid,
      title: v('title'),
      start: start.toISOString(),
      minutes: +v('minutes'),
      mode: v('mode'),
      status: v('status') as Meeting['status'],
      note: v('note'),
      owner: assignee,
      place: v('place'),
      reminders: offsets,
      attendees: fd.getAll('attendee').map(String),
      dealId: v('dealId'),
    };
    if (
      meeting.status === '已确认' &&
      offsets.length &&
      !data.members?.some((m) => m.active && m.role !== 'operations' && m.name === lead)
    )
      return setError('请选择会议负责人或取消邮件提醒。');
    if (meeting.status === '已完成' && !meeting.note) return setError('请记录会议结论。');
    commit(
      addLog(
        { ...data, meetings: store(data.meetings, meeting) },
        cid,
        '会议 · ' + meeting.status,
        [meeting.title, date.replace('T', ' '), meeting.note].filter(Boolean).join(' · '),
      ),
      '会议已保存 · 不向客户发送邀请',
    );
  }
  return (
    <Modal title={title} close={p.close}>
      <form onSubmit={submit} className="editor">
        {r.kind === 'customer' ? (
          <CustomerFields c={c} owner={owner} data={data} />
        ) : (
          <>
            <label className="wide">
              关联客户
              <select
                required
                value={cid}
                onChange={(e) => setId(e.target.value)}
                disabled={!!r.id || !!r.customerId}
              >
                <option value="">选择公司</option>
                {p.customers
                  .filter((x) => x.status !== '已停联' || x.id === cid)
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
              </select>
            </label>
            {r.kind === 'follow' ? (
              <>
                <label>
                  沟通方式
                  <select name="kind">
                    {options(['邮件', '有效沟通', '电话', '即时通讯', '现场沟通', '内部备注'])}
                  </select>
                </label>
                <label>
                  跟进后状态
                  <select
                    name="status"
                    defaultValue="等客户回复"
                    onChange={(e) => setStop(e.target.value === '已停联')}
                  >
                    {options(['等客户回复', '已跟进', '待我方回复', '已停联'])}
                  </select>
                </label>
                {contactList(c).length > 1 && (
                  <label className="wide">
                    本次联系人
                    <select name="contactLabel">
                      <option value="">未指定</option>
                      {contactList(c).map((person, index) => (
                        <option key={index}>
                          {[person.name, person.email || person.phone].filter(Boolean).join(' · ') ||
                            '联系人 ' + (index + 1)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="wide">
                  本次跟进内容
                  <textarea name="text" autoFocus required placeholder="记录客户反馈、需求或双方确认的事项" />
                </label>
                {!stopped && (
                  <label className="wide">
                    下一步行动
                    <input required name="next" placeholder="例如 发送样机试用安排" />
                  </label>
                )}
                {stopped && (
                  <>
                    <label className="wide">
                      停联原因
                      <input
                        name="stopReason"
                        required
                        maxLength={300}
                        list="stop-reasons"
                        placeholder="选择或填写原因"
                      />
                      <datalist id="stop-reasons">
                        {options(['客户退订', '明确拒绝', '邮箱无效', '重复客户', '其他禁联要求'])}
                      </datalist>
                    </label>
                    <label className="wide task-check">
                      <input type="checkbox" required /> 确认停止跟进，保存后无法在此恢复
                    </label>
                  </>
                )}
                <OwnerField data={data} current={c?.owner || undefined} initial={owner} />
                {!stopped && (
                  <label>
                    下次跟进日期
                    <input type="date" required name="due" min={today} defaultValue={shift(today, 3)} />
                  </label>
                )}
              </>
            ) : (
              <>
                <label className="wide">
                  会议主题
                  <input name="title" defaultValue={existingMeeting?.title} required autoFocus />
                </label>
                <label>
                  北京时间
                  <input
                    required
                    type="datetime-local"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
                <label>
                  时长（分钟）
                  <input
                    name="minutes"
                    type="number"
                    min="5"
                    max="600"
                    required
                    value={length || ''}
                    onChange={(e) => setLength(+e.target.value)}
                  />
                </label>
                <div className="wide zone-note">客户当地　{zoned(date + ':00+08:00', c?.zone || '')}</div>
                {conflict && (
                  <div className="wide late" role="status">
                    时间冲突 · {lead} 在这个时段还有「{conflict.title}」
                  </div>
                )}
                <label>
                  会议方式
                  <select name="mode" defaultValue={existingMeeting?.mode}>
                    {options([
                      ...new Set([
                        '线上会议',
                        '电话',
                        '现场拜访',
                        ...(existingMeeting?.mode ? [existingMeeting.mode] : []),
                      ]),
                    ])}
                  </select>
                </label>
                <label>
                  会议状态
                  <select
                    name="status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as Meeting['status'])}
                  >
                    {options(['邀约中', '已确认', '已完成', '未出席', '已取消'])}
                  </select>
                </label>
                <MeetingDelivery
                  data={data}
                  c={c}
                  meeting={existingMeeting}
                  owner={assignee}
                  pick={pickAssignee}
                  lead={lead}
                  status={status}
                  offsets={offsets}
                  setOffsets={setOffsets}
                />
                <label className="wide">
                  {status === '已完成' ? '会议结论' : status === '未出席' ? '后续安排' : '会议备注'}
                  <textarea name="note" required={status === '已完成'} defaultValue={existingMeeting?.note} />
                </label>
              </>
            )}
          </>
        )}
        {error && (
          <span role="alert" className="wide late">
            {error}
          </span>
        )}
        <footer className="wide">
          <small>
            <UserRoundCheck size={14} /> {data.team ? '保存到团队空间' : '仅演示保存，不会发信'}
          </small>
          <button type="button" className="btn" onClick={p.close}>
            取消
          </button>
          <button className="btn primary">保存</button>
        </footer>
      </form>
    </Modal>
  );
}
