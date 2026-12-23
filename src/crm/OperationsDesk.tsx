import { useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight, FileUp, LogOut, Pencil, Plus, RefreshCw, Search } from 'lucide-react';
import { type Customer, type Data, dayKey } from './model';
import { conflictMessage, contactList, customerFromForm } from './customer';
import { CustomerFields } from './CustomerFields';
import { Avatar, Empty, Mark, Modal } from './Shared';
import './operations-desk.css';

type DeskProps = {
  data: Data;
  onSave: (customers: Customer[]) => Promise<void>;
  onImport: () => void;
  onExit: () => void;
  onRefresh: () => void;
};

const limit = 30;
const missing = (c: Customer) => !contactList(c).some((p) => p.email || p.phone || p.whatsapp);

export function OperationsDesk({ data, onSave, onImport, onExit, onRefresh }: DeskProps) {
  const [query, search] = useState('');
  const [incomplete, filter] = useState(false);
  const [page, turn] = useState(0);
  const [editor, edit] = useState<Customer | 'new'>();
  const [error, warn] = useState('');
  const [saving, setSaving] = useState(false);
  const current = editor === 'new' ? undefined : editor;
  const term = query.trim().toLowerCase();
  const results = data.customers
    .filter(
      (c) =>
        (!incomplete || missing(c)) &&
        (!term ||
          [
            c.name,
            c.domain,
            c.owner,
            c.country,
            c.city,
            ...contactList(c).flatMap((p) => [p.name, p.email, p.phone, p.whatsapp]),
          ].some((v) => v?.toLowerCase().includes(term))),
    )
    .sort((a, b) => b.created.localeCompare(a.created) || a.name.localeCompare(b.name));
  const pages = Math.max(1, Math.ceil(results.length / limit));
  const index = Math.min(page, pages - 1);
  function open(c?: Customer | 'new') {
    if (saving) return;
    warn('');
    edit(c);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const c = customerFromForm(form, current, dayKey(), '');
    if (!c.name || !c.country || !c.type) return warn('请填写公司名称、国家或地区和客户类型。');
    if (!current && !c.owner) return warn('请选择负责人。');
    if (String(form.get('domain') || '').trim() && !c.domain) return warn('请填写有效的公司官网域名。');
    const conflict = conflictMessage(c, data.customers);
    if (conflict) return warn(conflict);
    warn('');
    setSaving(true);
    try {
      await onSave([c]);
      edit(undefined);
      if (!current) {
        search(c.name);
        filter(false);
        turn(0);
      }
    } catch (err) {
      warn(err instanceof Error ? err.message : '保存未完成，请重试。');
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="ops-desk">
      <header>
        <b>
          NEXBODY <span>CRM</span>
        </b>
        <Avatar name={data.user || ''} />
        <strong>{data.user} · 运营</strong>
        <button className="iconbtn" title="刷新资料" aria-label="刷新资料" onClick={onRefresh}>
          <RefreshCw size={16} />
        </button>
        <button className="iconbtn" title="退出登录" aria-label="退出登录" onClick={onExit}>
          <LogOut size={16} />
        </button>
      </header>
      <section>
        <div className="ops-head">
          <div>
            <h1>客户资料</h1>
            <small>维护公司与联系人资料。转交客户请联系主管。</small>
          </div>
          <button className="btn" onClick={onImport}>
            <FileUp size={16} />
            批量导入
          </button>
          <button className="btn primary" onClick={() => open('new')}>
            <Plus size={16} />
            录入客户
          </button>
        </div>
        <div className="ops-list">
          <div className="ops-tools">
            <button
              aria-pressed={!incomplete}
              onClick={() => {
                filter(false);
                turn(0);
              }}
            >
              全部客户 <span>{data.customers.length}</span>
            </button>
            <button
              aria-pressed={incomplete}
              onClick={() => {
                filter(true);
                turn(0);
              }}
            >
              缺联系方式 <span>{data.customers.filter(missing).length}</span>
            </button>
            <label>
              <Search size={16} />
              <input
                type="search"
                placeholder="搜索公司、地区、联系人或负责人"
                aria-label="搜索客户资料"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  turn(0);
                }}
              />
            </label>
          </div>
          <div className="ops-line ops-labels">
            <span>公司 / 官网</span>
            <span>地区 / 类型</span>
            <span>主要联系人</span>
            <span>负责人</span>
            <span>建档日期</span>
          </div>
          {results.slice(index * limit, (index + 1) * limit).map((c) => (
            <button key={c.id} className="ops-line" onClick={() => open(c)} aria-label={'编辑 ' + c.name}>
              <span>
                <Mark name={c.name} />
                <span>
                  <b>{c.name}</b>
                  <small>{c.domain || '暂无官网'}</small>
                </span>
              </span>
              <span>
                {[c.country, c.city].filter(Boolean).join(' · ')}
                <small>{c.type}</small>
              </span>
              <span>
                {c.contact || '未填姓名'}
                <small>{c.email || c.phone || c.contacts?.[0]?.whatsapp || '缺联系方式'}</small>
              </span>
              <span>{c.owner || '未分配'}</span>
              <span>{c.created}</span>
              <Pencil size={15} />
            </button>
          ))}
          {!results.length && (
            <Empty>
              {term
                ? '未找到匹配的客户，请更换关键词。'
                : incomplete
                  ? '暂无缺少联系方式的客户。'
                  : '暂无客户，可录入或批量导入客户资料。'}
            </Empty>
          )}
          <footer>
            <span>共 {results.length} 家</span>
            <button className="iconbtn" disabled={!index} aria-label="上一页" onClick={() => turn(index - 1)}>
              <ChevronLeft size={16} />
            </button>
            {index + 1} / {pages}
            <button
              className="iconbtn"
              disabled={index + 1 === pages}
              aria-label="下一页"
              onClick={() => turn(index + 1)}
            >
              <ChevronRight size={16} />
            </button>
          </footer>
        </div>
      </section>
      {editor && (
        <Modal title={current ? '编辑客户资料' : '录入客户'} close={() => open()}>
          <form className="editor" onSubmit={submit}>
            <CustomerFields data={data} c={current} owner="" />
            <footer className="wide">
              {error && (
                <small className="late" role="alert">
                  {error}
                </small>
              )}
              <button type="button" className="btn" disabled={saving} onClick={() => open()}>
                取消
              </button>
              <button className="btn primary" disabled={saving}>
                {saving ? '保存中…' : '保存资料'}
              </button>
            </footer>
          </form>
        </Modal>
      )}
    </div>
  );
}
