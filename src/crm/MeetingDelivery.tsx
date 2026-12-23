import { Mail, CalendarClock } from 'lucide-react';
import type { Data, Meeting, Customer } from './model';
import { trialView } from './trial';

export function MeetingDelivery({
  data,
  c,
  meeting,
  owner,
  pick,
  status,
  lead,
  offsets,
  setOffsets,
}: {
  data: Data;
  c?: Customer;
  meeting?: Meeting;
  owner: string;
  pick: (name: string) => void;
  status: string;
  lead: string;
  offsets: number[];
  setOffsets: (values: number[]) => void;
}) {
  const team = data.members?.filter((m) => m.active && m.role !== 'operations') || [],
    target = team.find((m) => m.name === lead);
  return (
    <>
      <label>
        会议负责人
        <select value={owner} onChange={(e) => pick(e.target.value)}>
          <option value="">随客户转交 · {c?.owner || '待分配'}</option>
          {team.map((m) => (
            <option key={m.name}>{m.name}</option>
          ))}
        </select>
      </label>
      <label>
        关联商机
        <select name="dealId" key={c?.id} defaultValue={meeting?.dealId || ''}>
          <option value="">不关联</option>
          {data.deals
            .filter((d) => d.customerId === c?.id)
            .map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
        </select>
      </label>
      <label className="wide">
        会议链接或见面地点
        <input
          name="place"
          maxLength={600}
          defaultValue={meeting?.place}
          placeholder="https://… 或展馆、展位号"
        />
      </label>
      <div className="wide delivery-box">
        <strong>
          <Mail size={16} />
          会议邮件提醒
        </strong>
        {data.team && !trialView && <p>只向已开启提醒的在职成员发送，不发给客户。</p>}
        <p>
          {lead
            ? lead + ' · ' + (target?.notify ? target.email || '已开启提醒' : '未开启接收')
            : '请选择有效负责人'}
        </p>
        <div className="tickrow">
          {[
            [1440, '提前 24 小时'],
            [30, '提前 30 分钟'],
          ].map(([n, text]) => (
            <label key={n}>
              <input
                type="checkbox"
                checked={offsets.includes(+n)}
                onChange={(e) =>
                  setOffsets(e.target.checked ? [...offsets, +n] : offsets.filter((x) => x !== +n))
                }
              />
              {text}
            </label>
          ))}
        </div>
        {team.length > 1 && (
          <details open={!!meeting?.attendees?.length}>
            <summary>一同提醒其他内部成员</summary>
            <div className="tickrow">
              {team
                .filter((m) => m.name !== lead)
                .map((m) => (
                  <label key={m.name}>
                    <input
                      type="checkbox"
                      name="attendee"
                      disabled={!m.notify}
                      value={m.name}
                      defaultChecked={meeting?.attendees?.includes(m.name)}
                    />
                    {m.name}
                    {!m.notify ? '（已关闭）' : ''}
                  </label>
                ))}
            </div>
          </details>
        )}
        <small>
          <CalendarClock size={14} />
          {!offsets.length
            ? '仅站内，不发送邮件'
            : !data.team
              ? '演示空间仅预览提醒设置，不发邮件'
              : trialView
                ? '本机试用仅保存设置，不发邮件'
                : !data.emailEnabled
                  ? '发信服务未启用，仅保存设置'
                  : status === '已确认'
                    ? '确认后通知内部成员，自动跳过已过的提醒时间'
                    : status === '已取消'
                      ? '撤销待发提醒，并通知已收到确认的成员'
                      : '只有已确认的会议才安排提醒'}
        </small>
      </div>
    </>
  );
}
