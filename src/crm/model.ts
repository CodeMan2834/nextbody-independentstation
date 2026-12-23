export const stages = ['需求确认', '演示试用', '商务洽谈', '已赢单', '已失单'] as const;
export type Rules = { limit: number; gap: number; wait: number; grace: number; cooldown: number };
export type Stage = (typeof stages)[number];
export const products = ['X60', 'OneScan', 'F20'];
export const owners = ['Ling Luo', 'Alex Chen', 'Mia Lin', 'Eric Wang'];
export type Contact = {
  name: string;
  email: string;
  phone: string;
  role: string;
  title: string;
  whatsapp: string;
  linkedin: string;
};
export type Member = {
  name: string;
  email: string;
  active: boolean;
  role: 'admin' | 'sales' | 'operations';
  notify: boolean;
  login: string;
};
export type Task = {
  id: string;
  customerId: string;
  title: string;
  owner: string;
  due: string;
  done: boolean;
  result?: string;
  dealId?: string;
};
export type Customer = {
  promotedProduct?: string;
  transfers?: { at: string; owner: string }[];
  mailHold?: string;
  pool?: {
    state: 'public' | 'assigned';
    releasedAt: string;
    assignedAt?: string;
    priorOwner: string;
    reason: string;
    availableAt: string;
    times: number;
  };
  initialOwner?: string;
  mailEvents?: {
    at: string;
    kind: 'sent' | 'reply' | 'contact' | 'bounce' | 'auto';
    id: string;
    originalId?: string;
    owner?: string;
  }[];
  approvedEmails?: string[];
  grade?: string;
  intent?: string;
  domain?: string;
  tags?: string[];
  products?: string[];
  contacts?: Contact[];
  stopReason?: string;
  city?: string;
  scale?: string;
  requirements?: string;
  meetingHint?: string;
  id: string;
  name: string;
  country: string;
  zone: string;
  source: string;
  type: string;
  owner: string;
  contact: string;
  email: string;
  phone: string;
  product: string;
  created: string;
  status: string;
  next: string;
  due: string;
  summary: string;
  history: { at: string; kind: string; text: string }[];
};
export type Deal = {
  qualification?: string;
  owner?: string;
  quantity?: number;
  currency?: string;
  quoteVersion?: string;
  validUntil?: string;
  probability?: number;
  competitor?: string;
  reason?: string;
  id: string;
  customerId: string;
  title: string;
  product: string;
  stage: Stage;
  value: number;
  closeDate: string;
  created: string;
};
export type Meeting = {
  owner?: string;
  place?: string;
  reminders?: number[];
  attendees?: string[];
  dealId?: string;
  id: string;
  customerId: string;
  title: string;
  start: string;
  minutes: number;
  mode: string;
  status: '邀约中' | '已确认' | '已完成' | '已取消' | '未出席';
  note: string;
};
export type Data = {
  rules?: Rules;
  customers: Customer[];
  deals: Deal[];
  meetings: Meeting[];
  tasks?: Task[];
  members?: Member[];
  canManage?: boolean;
  operationsOnly?: boolean;
  profileOwners?: string[];
  user?: string;
  emailEnabled?: boolean;
  team?: boolean;
};
// Deliberately project only the fields supported by the operations endpoint.
export function profileOperation(customer: Customer) {
  const fields = [
    'id', 'name', 'country', 'zone', 'source', 'type', 'owner', 'contact', 'email',
    'phone', 'product', 'domain', 'city', 'scale', 'products', 'contacts',
  ] as const;
  return {
    type: 'profile',
    id: customer.id,
    value: Object.fromEntries(fields.map((key) => [key, customer[key]])),
  };
}
export type Props = Data & {
  release?: (id: string) => void;
  today: string;
  readOnly: boolean;
  openCustomer: (id: string) => void;
  editMeeting: (id?: string, day?: string, customerId?: string) => void;
  editDeal: (id?: string, customerId?: string, stage?: Stage) => void;
  moveDeal: (id: string, stage: Stage) => void;
};
export function dayKey(d = new Date()) {
  return d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
}
export function shift(day: string, n: number) {
  return new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}
export const usd = (n: number) => '$' + n.toLocaleString('en-US', { maximumFractionDigits: 0 });
export const dateLabel = (s: string) => (s ? s.slice(5, 10).replace('-', '/') : '未指定');
export const clock = (iso: string, zone = 'Asia/Shanghai') =>
  new Date(iso).toLocaleTimeString('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' });
