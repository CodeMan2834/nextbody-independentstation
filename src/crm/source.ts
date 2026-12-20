import { dayKey, type Customer, type Data, type Meeting } from './model';

type Row = {
  domain: string;
  meetingHint?: { excerpt: string };
  company: string;
  business_email?: string;
  country?: string;
  segment?: string;
  added?: string;
  reviewed_on?: string;
  action?: string;
  due?: string;
  note?: string;
  evidence?: string;
  owner?: string;
  stage?: string;
  feedback?: string;
  product?: string;
  trialInferredProduct?: boolean;
  submitted_at?: string;
  lastPersonalAt?: string;
  conversation?: string;
  blocked?: number;
  mail_state?: string;
  meeting?: { when: string; status: string; mode: string; zone: string; place?: string; outcome?: string };
  log?: { at: string; kind?: string; summary: string }[];
};
function contactStatus(r: Row) {
  if (r.blocked || ['硬退信', '退订', '拒绝'].includes(r.feedback || '')) return '已停联';
  if (r.conversation === '待我方回复') return '待我方回复';
  if (r.mail_state === 'uncertain') return '待核实';
  if (r.mail_state === 'sending') return '发送中';
  if (r.stage === '暂缓') return '暂缓';
  if (r.mail_state === 'queued') return '首封排队中';
  const ts = (date?: string) => Date.parse(date || '') || 0;
  let touched = Math.max(ts(r.submitted_at), ts(r.lastPersonalAt)),
    bounce = 0;
  for (const h of r.log || []) {
    if (h.kind === '退信通知' || h.kind === '硬退信') bounce = Math.max(bounce, ts(h.at));
    if (['销售已回信', '收到回信', '历史回信'].includes(h.kind || '')) touched = Math.max(touched, ts(h.at));
  }
  if (bounce && bounce >= touched) return '退信待核实';
  if (r.conversation?.includes('等客户')) return '等客户回复';
  return r.conversation === '尚未发信' ? '待首次联系' : r.conversation || '待核实';
}
export function snapshot(body: { items: Row[]; lastSync?: string; partial?: boolean }) {
  if (!Array.isArray(body.items)) throw Error('未识别的拓客库格式');
  const meetings: Meeting[] = [];
  const customers = body.items.map((r): Customer => {
    const m = r.meeting;
    let zone = m?.zone || '';
    if (zone) {
      try {
        new Intl.DateTimeFormat('en', { timeZone: zone });
      } catch {
        zone = '';
      }
    }
    const valid = (s?: string) => !!s && Number.isFinite(Date.parse(s));
    if (m && valid(m.when) && ['已确认', '邀约中', '已完成', '已取消', '未出席'].includes(m.status)) {
      meetings.push({
        id: r.domain,
        customerId: r.domain,
        title: r.company + ' · ' + m.mode + '会议',
        start: new Date(m.when).toISOString(),
        minutes: 0,
        status: m.status as Meeting['status'],
        mode: m.mode,
        place: m.place || '',
        reminders: [],
        note: [m.place, m.outcome].filter(Boolean).join(' · '),
      });
    }
    const status = contactStatus(r);
    const added = r.added || r.reviewed_on;
    return {
      id: r.domain,
      name: r.company,
      domain: r.domain,
      meetingHint: r.meetingHint?.excerpt || '',
      stopReason: status === '已停联' ? r.feedback || '拓客库已停联' : '',
      country: r.country || '待确认',
      zone,
      source: '拓客库',
      type: r.segment || '未分类',
      owner: r.owner || '',
      contact: '',
      email: r.business_email || '',
      phone: '',
      product: r.trialInferredProduct ? '未记录' : r.product || '未记录',
      ...(r.trialInferredProduct ? { promotedProduct: r.product } : {}),
      created: valid(added) ? dayKey(new Date(added!)) : '',
      status,
      next: r.action || '',
      due: r.due || '',
      summary: [
        r.trialInferredProduct ? '推广产品 ' + r.product + '，客户意向未确认' : '',
        r.stage,
        r.feedback,
        r.mail_state === 'queued'
          ? '首封邮件已排队，请勿重复发送'
          : r.mail_state === 'sending'
            ? '首封邮件发送中'
            : r.mail_state === 'uncertain'
              ? '发信结果待确认'
              : '',
        r.note,
        r.evidence,
      ]
        .filter(Boolean)
        .join(' · '),
      history: (r.log || [])
        .filter((l) => valid(l.at))
        .map((l) => ({ at: l.at, kind: l.kind || '拓客记录', text: l.summary }))
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
    };
  });
  const data: Data = { customers, meetings, deals: [] };
  return { data, sync: body.lastSync, partial: body.partial };
}
export type Live = ReturnType<typeof snapshot>;
