import { useState, type FormEvent } from 'react';
import { CircleCheck, Trash2 } from 'lucide-react';
import { type Data, type Task, shift } from './model';
import { Modal } from './Shared';
import { OwnerField } from './CustomerFields';
import type { FormRequest } from './Record';

type TaskEditorProps = {
  request: FormRequest;
  data: Data;
  today: string;
  owner: string;
  close: () => void;
  save: (item: Task, remove: boolean) => void;
};

export function TaskEditor({ request, data, today, owner, close, save }: TaskEditorProps) {
  const current = data.tasks?.find((t) => t.id === request.id);
  const [cid, setId] = useState(current?.customerId || request.customerId || '');
  const [done, setDone] = useState(current?.done || false);
  const [remove, confirmRemove] = useState(false);
  const [error, setError] = useState('');
  const customer = data.customers.find((c) => c.id === cid);
  const stopped = customer?.status === '已停联';
  const deals = data.deals.filter((d) => d.customerId === cid);
  const locked = data.canManage === false;
  const member = locked ? data.user : owner;
  const candidates = data.customers
    .filter((c) => c.id === cid || c.status !== '已停联')
    .sort((a, b) => a.name.localeCompare(b.name, 'zh'));

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const val = (key: string) => String(form.get(key) || '').trim();
    if (!customer || stopped) return setError('请选择可以跟进的客户。');
    if (!val('title')) return setError('请填写任务内容。');
    const assignee = locked ? current?.owner || data.user : val('owner');
    if (!assignee) return setError('请先指定任务负责人。');
    save(
      {
        ...current,
        id: current?.id || crypto.randomUUID(),
        customerId: cid,
        title: val('title'),
        owner: assignee,
        due: val('due'),
        done,
        result: val('result'),
        dealId: val('dealId') || undefined,
      },
      false,
    );
  }

  return (
    <Modal title={current ? '编辑任务' : '新建任务'} close={close}>
      <form className="editor" onSubmit={submit}>
        <label className="wide">
          关联客户
          <select
            required
            value={cid}
            disabled={!!request.id || !!request.customerId}
            onChange={(e) => setId(e.target.value)}
          >
            <option value="">选择公司</option>
            {candidates.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {deals.length > 0 && (
          <label className="wide">
            关联商机
            <select name="dealId" key={cid} defaultValue={current?.dealId || ''}>
              <option value="">不关联商机</option>
              {deals.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="wide">
          任务内容
          <input
            name="title"
            autoFocus
            required
            maxLength={180}
            defaultValue={current?.title}
            placeholder="例如 核对 X60 报价单和交期"
          />
        </label>
        <OwnerField
          key={cid + '/owner'}
          current={current?.owner}
          initial={customer?.owner || member}
          data={data}
        />
        <label>
          截止日期
          <input type="date" name="due" required defaultValue={current?.due || shift(today, 1)} />
        </label>
        <label className="wide">
          {done ? '完成结果' : '任务备注'}
          <textarea name="result" maxLength={2000} defaultValue={current?.result} />
        </label>
        <label className="wide task-check">
          <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} />
          <CircleCheck size={16} /> 标记为已完成
        </label>
        {stopped && <span className="wide late">客户已停联，请勿继续跟进。</span>}
        {error && (
          <span className="wide late" role="alert">
            {error}
          </span>
        )}
        <footer className="wide">
          {current &&
            (remove ? (
              <>
                <small>确认删除此任务？</small>
                <button type="button" className="btn" onClick={() => confirmRemove(false)}>
                  保留
                </button>
                <button type="button" className="btn task-remove" onClick={() => save(current, true)}>
                  确认删除
                </button>
              </>
            ) : (
              <button className="textlink task-remove" type="button" onClick={() => confirmRemove(true)}>
                <Trash2 size={14} /> 删除任务
              </button>
            ))}
          {!remove && (
            <>
              <button type="button" className="btn task-cancel" onClick={close}>
                取消
              </button>
              <button className="btn primary" disabled={stopped}>
                保存
              </button>
            </>
          )}
        </footer>
      </form>
    </Modal>
  );
}
