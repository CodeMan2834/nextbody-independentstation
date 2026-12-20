import { z } from 'zod';

const mailKinds = new Set(['收到回信', '历史回信', '销售已回信']);
const contactKinds = new Set([...mailKinds, '邮件', '电话', '即时通讯', '现场沟通', '有效沟通', '跟进']);
const address = z.email().max(254);
const norm = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');
const domain = (s) =>
  norm(s)
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0];
const eventKey = (e) => JSON.stringify([Date.parse(e.at), e.kind, e.text]);

// Lowercasing can reveal conflicts that did not exist as literal Map keys.
// An ambiguous key stays unusable even if a later entry repeats one claimant.
function claim(index, key, id) {
  if (!key || !id) return;
  if (index.has(key) && index.get(key) !== id) index.set(key, null);
  else index.set(key, id);
}

function uniqueRows(rows) {
  const seen = new Map();
  for (const m of rows) {
    const key = m.id || JSON.stringify([m.peer, m.at, m.kind, m.subject, m.excerpt]);
    if (!seen.has(key)) seen.set(key, m);
    else {
      const old = seen.get(key);
      if (
        old &&
        ['peer', 'domain', 'suggested', 'reason', 'kind', 'at', 'subject', 'excerpt'].some(
          (field) => old[field] !== m[field],
        )
      )
        seen.set(key, null);
    }
  }
  return [...seen.values()].filter(Boolean);
}

function merge(customer, messages) {
  if (!messages || customer.status === '已停联' || customer.stopReason || customer.blocked) return customer;
  const history = [...(customer.history || [])];
  const seen = new Set(history.map(eventKey));
  let latest = -Infinity;
  let status = customer.status;
  for (const e of history) {
    if (contactKinds.has(e.kind) && Date.parse(e.at) > latest) latest = Date.parse(e.at);
  }
  // On an exact tie, keep existing CRM activity or prefer a sales response
  // over a new incoming item. Older imports must not undo a later follow-up.
  messages.sort(
    (a, b) =>
      Date.parse(b.at) - Date.parse(a.at) ||
      Number(b.kind === '销售已回信') - Number(a.kind === '销售已回信'),
  );
  for (const m of messages) {
    const e = { at: m.at, kind: m.kind, text: m.kind + ' · ' + (m.subject || '') + ' ' + (m.excerpt || '') };
    const key = eventKey(e);
    if (seen.has(key)) continue;
    seen.add(key);
    history.push(e);
    const at = Date.parse(e.at);
    if (at > latest) {
      status = e.kind === '销售已回信' ? '等客户回复' : '待我方回复';
      latest = at;
    }
  }
  history.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { ...customer, history, status };
}

// Read-only projection, never written into CRM history or outreach_received.
// Run on the entire server-side customer list before applying user scope.
export function matchUnassigned(data, unmatched = [], approved = new Map()) {
  const owners = new Map();
  const grants = new Map();
  const domains = new Map();
  const grouped = new Map();
  if (approved instanceof Map) {
    for (const [email, id] of approved) claim(grants, norm(email), id);
  }
  for (const c of data.customers) {
    claim(domains, domain(c.domain || c.id), c.id);
    claim(owners, norm(c.email), c.id);
    for (const contact of c.contacts || []) claim(owners, norm(contact.email), c.id);
  }
  for (const m of uniqueRows(unmatched)) {
    if (m.domain || !mailKinds.has(m.kind) || !Number.isFinite(Date.parse(m.at))) continue;
    if (m.reason === '联系人与邮件线程指向不同企业') continue;
    // Legacy unmatched outbox rows only retain the first recipient. Without
    // positive confirmation of a single recipient they may cross accounts.
    if (m.kind === '销售已回信' && m.reason && m.reason !== '单一外发收件人') continue;
    const peer = norm(m.peer);
    if (!address.safeParse(peer).success || /[@.]nexbodyfit\.com$/.test(peer)) continue;
    const id = grants.get(peer);
    if (!id || owners.get(peer) !== id) continue;
    if (m.suggested && domains.get(domain(m.suggested)) !== id) continue;
    if (!grouped.has(id)) grouped.set(id, []);
    grouped.get(id).push(m);
  }
  return { ...data, customers: data.customers.map((c) => merge(c, grouped.get(c.id))) };
}
