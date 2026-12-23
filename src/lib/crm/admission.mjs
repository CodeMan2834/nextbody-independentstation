import { statement as sql } from '../outreach/store.mjs';

// Production membership is an explicit CRM record. A read-only demo/trial may
// still use the original adapter to visualize its own snapshot.
export const formalSource = (adapt) =>
  Object.assign(
    (mailbox, accepted) =>
      adapt({
        ...mailbox,
        items: mailbox.items.filter((r) => accepted.has(r.domain)),
      }),
    { formal: true, single: (r) => adapt({ items: [r] }).data.customers[0] },
  );
const norm = (s) => (s || '').trim().toLowerCase();
export function keys(c) {
  const emails = [c.email, ...(c.contacts || []).map((x) => x.email)];
  const name = norm(c.name);
  const domain = norm(c.domain)
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split(/[/?#:]/)[0]
    .replace(/\.$/, '');
  return new Set([
    ...[name, name.normalize('NFKC').replace(/\s+/g, ' ')].filter(Boolean).map((n) => 'n:' + n),
    ...(domain ? ['d:' + domain] : []),
    ...emails.filter(Boolean).map((x) => 'e:' + norm(x)),
  ]);
}
export const refusal = (message, status = 409) => {
  throw Object.assign(new Error(message), { status, publicMessage: message });
};
const rawKeys = (r) => keys({ name: r.company, domain: r.domain, email: r.business_email });
const intersects = (a, b) => [...a].some((k) => b.has(k));
const stopped = (r) => !!r.blocked || ['退订', '硬退信', '拒绝'].includes(r.feedback) || r.stage === '已关闭';
const pending = (r) => ['sending', 'uncertain'].includes(r.mail_state);
const human = (m) => ['收到回信', '历史回信'].includes(m.kind);
const replies = (r) => (r.log || []).filter(human).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
export function candidates(state, dismissals = new Map()) {
  const known = new Set(state.data.customers.flatMap((c) => [...keys(c)]));
  const items = [];
  for (const r of state.mailbox.items) {
    if (state.imported.has(r.domain)) continue;
    const mail = replies(r);
    if (!mail.length && !r.owner?.trim()) continue;
    const lastReply = mail[0]?.at || '';
    const dismissedAt = dismissals.get(r.domain);
    items.push({
      domain: r.domain,
      company: r.company,
      country: r.country || '',
      product: r.product || '',
      email: r.business_email || '',
      owner: r.owner || '',
      replyCount: mail.length,
      lastReply,
      excerpt: (mail[0]?.excerpt || '').slice(0, 600),
      assignedOnly: !mail.length,
      dismissed: !!dismissedAt && (!lastReply || Date.parse(lastReply) <= Date.parse(dismissedAt)),
      blocked: stopped(r) || pending(r),
      duplicate: intersects(rawKeys(r), known),
    });
  }
  return {
    items: items.sort((a, b) => b.lastReply.localeCompare(a.lastReply)),
    unmatched: state.mailbox.unmatched.filter(human).length,
  };
}
export function checkAdmission(state, admin, old, item, op, writes, now, confirmations) {
  if (!state.mailbox) return;
  const prior = old ? keys(old) : new Set();
  const ids = new Set([...keys(item)].filter((k) => !prior.has(k)));
  const hits = state.mailbox.items.filter(
    (r) => (!old || r.domain !== old.id) && (r.domain === item.id || intersects(rawKeys(r), ids)),
  );
  if (!hits.length) {
    if (op.link) refusal('关联信息已变化，请重新核对。');
    return;
  }
  if (!admin) refusal('此公司已在拓客库，请联系主管核对后关联建档。', 403);
  if (hits.some(stopped)) refusal(item.name + ' 已停联、拒绝或关闭，请先在拓客库核实。');
  if (hits.some(pending)) refusal(item.name + ' 有待核实的发送状态，请先确认发信结果。');
  if (hits.length > 1 || old) refusal(item.name + ' 与其他拓客记录冲突，请核实公司、域名和邮箱。');
  const r = hits[0];
  if (state.imported.has(r.domain)) refusal(item.name + ' 已在 CRM 建档。');
  if (!op.link) {
    confirmations.push({
      id: item.id,
      domain: r.domain,
      company: r.company,
      name: item.name,
    });
    return;
  }
  if (op.link !== r.domain || item.id !== r.domain || item.domain !== r.domain || !item.owner)
    refusal('关联建档必须确认原公司域名并指定负责人。');
  if (op.fromReview && !replies(r).length && !r.owner?.trim()) refusal('线索已变化，请刷新列表。');
  if (r.mail_state === 'queued') {
    writes.push(
      sql(
        "UPDATE outreach_companies SET mail_state='draft',revision=revision+1 WHERE domain=? AND mail_state='queued'",
        r.domain,
      ),
    );
    writes.push(
      sql(
        'INSERT INTO outreach_history(domain,at,summary) VALUES(?,?,?)',
        r.domain,
        now,
        '已转入 CRM，取消排队中的首封邮件',
      ),
    );
  }
  for (const identity of rawKeys(r))
    writes.push(sql('INSERT OR IGNORE INTO crm_exclusion VALUES (?)', identity));
  return r;
}
