import { owners, type Contact, type Customer, type Data } from './model';

export const grades = ['S', 'A', 'B', 'C', '未评级'];
export const intents = ['高', '中', '低', '未知'];

export function productList(c?: Customer) {
  return [...new Set([c?.product || '', ...(c?.products || [])].filter((s) => s && s !== '未记录'))];
}

export const blankContact = (): Contact => ({
  name: '',
  email: '',
  phone: '',
  title: '',
  role: '',
  whatsapp: '',
  linkedin: '',
});

export function contactList(c?: Customer): Contact[] {
  if (c?.contacts?.length) return c.contacts;
  if (!c || !(c.contact || c.email || c.phone)) return [];
  return [{ ...blankContact(), name: c.contact, email: c.email, phone: c.phone }];
}

export function normalizeDomain(value = '') {
  if (!value.trim()) return '';
  try {
    const url = new URL(value.includes('://') ? value : 'https://' + value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
    const domain = url.hostname.replace(/^www\./, '').replace(/\.$/, '');
    return domain.includes('.') && !domain.startsWith('.') && !domain.includes('..') ? domain : '';
  } catch {
    return '';
  }
}

// Re-check all contacts, including any that aren't currently primary.
export function conflictMessage(record: Customer, all: Customer[]) {
  const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
  const emails = contactList(record)
    .map((p) => normalize(p.email))
    .filter(Boolean);
  if (new Set(emails).size < emails.length) return '同一邮箱出现多次，请检查联系人。';
  const domain = normalizeDomain(record.domain);
  const conflict = all.find(
    (other) =>
      other.id !== record.id &&
      (normalize(other.name) === normalize(record.name) ||
        (domain && domain === normalizeDomain(other.domain)) ||
        contactList(other).some((p) => p.email && emails.includes(normalize(p.email)))),
  );
  if (!conflict) return '';
  return (
    '公司、官网或联系人邮箱与「' +
    conflict.name +
    '」重复。' +
    (conflict.status === '已停联' ? '该客户已停联，请勿再次联系。' : '请先查看已有档案。')
  );
}

export function eligibleOwners(data: Data, current?: string): string[] {
  if (data.operationsOnly) return current !== undefined ? [current] : data.profileOwners || [];
  const active =
    data.members
      ?.filter((person) => person.active && person.role !== 'operations')
      .map((person) => person.name) ?? owners;
  if (data.canManage === false) return [current || data.user || ''].filter(Boolean);
  return current ? [...new Set([...active, current])] : active;
}

export function customerFromForm(
  fd: FormData,
  current: Customer | undefined,
  today: string,
  user: string,
): Customer {
  const value = (name: string) => String(fd.get(name) || '').trim();
  const contacts = fd
    .getAll('contactKey')
    .map((key) => {
      const contact = blankContact();
      for (const field of Object.keys(contact) as (keyof Contact)[]) {
        contact[field] = value(key + '.' + field);
      }
      return contact;
    })
    .filter((contact) => Object.values(contact).some(Boolean));
  const products = fd.getAll('product').map(String);
  const tags = [
    ...new Set(
      value('tags')
        .split(/[,，、;；\n]/)
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
  const primary = contacts[0] || blankContact();
  const approvedEmails = fd
    .getAll('contactKey')
    .filter((key) => fd.has(key + '.approve'))
    .map((key) => value(key + '.email').toLowerCase())
    .filter(Boolean);
  return {
    ...current,
    id: current?.id || crypto.randomUUID(),
    created: current?.created ?? today,
    approvedEmails,
    name: value('name'),
    country: value('country'),
    zone: value('zone'),
    city: value('city'),
    domain: current && current.domain === current.id ? current.id : normalizeDomain(value('domain')),
    scale: value('scale'),
    requirements: value('requirements'),
    type: value('type'),
    source: value('source'),
    tags,
    grade: value('grade'),
    intent: value('intent'),
    contact: primary.name,
    email: primary.email,
    phone: primary.phone,
    contacts,
    product: products[0] || '',
    products,
    summary: value('summary'),
    owner: fd.has('owner') ? value('owner') : current?.owner || user,
    status: current?.status || '待首次联系',
    history: current?.history || [],
    due: current?.due || '',
    next: current?.next || '',
  };
}
