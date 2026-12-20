import {
  Aperture,
  AudioLines,
  Boxes,
  Hexagon,
  Origami,
  Layers,
  Mountain,
  Waves,
  UserRound,
  X,
  CircleDashed,
} from 'lucide-react';
import { useRef, useEffect, type ReactNode } from 'react';
import type { Customer } from './model';

const marks = [Aperture, Mountain, Waves, Hexagon, Layers, Origami, Boxes, AudioLines];
const tones = [
  ['#e9e7ff', '#5743d7'],
  ['#dbf5ef', '#008578'],
  ['#e2efff', '#2462c4'],
  ['#ffeada', '#bb541d'],
  ['#ffe5ed', '#bc4066'],
  ['#e3f5fd', '#0e769f'],
  ['#efe0fa', '#8936b7'],
  ['#edeff4', '#43516b'],
];
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
export function Mark({ name, size = 32 }: { name: string; size?: number }) {
  const h = hash(name),
    Icon = marks[h % 8],
    [background, color] = tones[(h >> 4) & 7];
  return (
    <span
      className="crm-mark"
      style={{ background, color, width: size, height: size, borderRadius: Math.ceil(size * 0.26) }}
    >
      <Icon size={Math.round(size * 0.59)} strokeWidth={2.25} />
    </span>
  );
}
export function Avatar({ name, size = 24 }: { name: string; size?: number }) {
  const [background, color] = tones[name === 'Ling Luo' ? 0 : (hash(name) >> 3) & 7];
  return (
    <span
      className="crm-mark"
      title={name || '待分配'}
      style={{
        background: name ? background : '#edf0f5',
        color,
        width: size,
        height: size,
        borderRadius: '50%',
        fontSize: Math.round(size * 0.39),
      }}
    >
      {name ? (
        name
          .split(/\s+/)
          .slice(0, 2)
          .map((p) => p[0])
          .join('')
          .toUpperCase()
      ) : (
        <UserRound size={size * 0.58} />
      )}
    </span>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="crm-empty">
      <CircleDashed size={24} />
      {children}
    </div>
  );
}
export function Modal({
  title,
  children,
  close,
  panel = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  panel?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    d.querySelector<HTMLElement>('.searchbox input,.editor input:not([type="date"]),.editor textarea')?.focus(
      { preventScroll: true },
    );
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={'crm-modal' + (panel ? ' detail-panel' : '')}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <div className="modal-bar">
          <h2>{title}</h2>
          <button autoFocus={panel} className="iconbtn" onClick={close} aria-label="关闭">
            <X size={19} />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
export function Status({ value }: { value: string }) {
  const tone =
    value === '待我方回复'
      ? 'purple'
      : value.includes('停') || value === '已失单' || value === '暂缓'
        ? 'gray'
        : value === '待首次联系' || value === '邀约中' || value.includes('待核实')
          ? 'amber'
          : value.includes('等客户') || value === '首封排队中' || value === '发送中'
            ? 'blue'
            : 'green';
  return <span className={'crm-status ' + tone}>{value}</span>;
}
export function dueLabel(c: Customer, today: string) {
  return !c.due
    ? '未排期'
    : c.due === today
      ? '今天'
      : c.due < today
        ? '逾期 ' + Math.round((Date.parse(today) - Date.parse(c.due)) / 86400000) + ' 天'
        : c.due.slice(5).replace('-', '/');
}
export const filters = [
  '全部客户',
  '待我方回复',
  '逾期未跟进',
  '未分配',
  '今日跟进',
  '待首次联系',
  '等客户回复',
  '已跟进',
  '已停联',
  '待回收',
  '首封排队中',
  '退信待核实',
  '暂缓',
  '待核实',
  '发送中',
];
export function group(c: Customer, filter: string, today: string) {
  if (filter === '全部客户') return true;
  if (filter === '已停联') return c.status === filter;
  if (c.status === '已停联') return false;
  if (filter === '逾期未跟进') return !!c.due && c.due < today;
  if (filter === '未分配') return !c.owner;
  if (filter === '今日跟进') return c.due === today;
  return c.status === filter;
}
export const matches = (c: Customer, q: string) =>
  [
    c.name,
    c.email,
    c.contact,
    c.country,
    c.product,
    c.promotedProduct,
    c.products,
    c.domain,
    c.tags,
    c.phone,
    c.city,
    ...(c.contacts || []).flatMap((x) => Object.values(x)),
  ]
    .join(' ')
    .toLowerCase()
    .includes(q.trim().toLowerCase());
export function queue(customers: Customer[], today: string) {
  const level = (c: Customer) =>
    c.status === '待我方回复'
      ? 0
      : group(c, filters[2], today)
        ? 1
        : c.due === today
          ? 2
          : ['待首次联系', '退信待核实', '待核实'].includes(c.status)
            ? 3
            : 4;
  return customers
    .filter((c) => c.status !== '已停联' && level(c) < 4)
    .sort((a, b) => level(a) - level(b) || (a.due || '9999').localeCompare(b.due || '9999'));
}
