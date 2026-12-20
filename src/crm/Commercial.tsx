import { useState, type FormEvent } from 'react';
import { FileText, ShieldCheck } from 'lucide-react';
import { products, stages, type Data, type Deal, type Stage } from './model';
import { Modal, Empty } from './Shared';
import { addLog, type FormRequest, type Commit } from './Record';

export const currencies = ['USD', 'EUR', 'CNY'];
export const currencyOf = (deal: Deal) => deal.currency || 'USD';
export const formatMoney = (amount: number, currency: string) => {
  const symbol =
    currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'CNY' ? '¥' : currency + ' ';
  return symbol + amount.toLocaleString('en-US', { maximumFractionDigits: 2 });
};
export const money = (deal: Deal) => (deal.value > 0 ? formatMoney(deal.value, currencyOf(deal)) : '待估');
const qualifications = ['有效回复', '明确询盘', '现场或电话确认'];
const nameKey = (name: string) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

// Store each quoted total once. Quantity is descriptive, never a second multiplier.
export function totalsByCurrency(deals: Deal[]) {
  const cents = new Map<string, number>();
  for (const d of deals) {
    if (!(d.value > 0)) continue;
    const key = currencyOf(d);
    cents.set(key, (cents.get(key) || 0) + Math.round(d.value * 100));
  }
  return [...cents]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, value]) => ({
      code,
      amount: value / 100,
    }));
}

export function DealEditor({
  data,
  request,
  commit,
  close,
  today,
}: {
  data: Data;
  request: FormRequest;
  commit: Commit;
  close: () => void;
  today: string;
}) {
  const existing = data.deals.find((d) => d.id === request.id);
  const [cid, setCid] = useState(existing?.customerId || request.customerId || '');
  const [stage, setStage] = useState<Stage>(request.stage || existing?.stage || stages[0]);
  const closed = stage.startsWith('已');
  const requireAmount = stage === '商务洽谈' || stage === '已赢单';
  const requireDate = closed || requireAmount;
  const [date, setDate] = useState(
    existing && existing.stage.startsWith('已') === closed ? existing.closeDate : closed ? today : '',
  );
  const [error, setError] = useState('');
  const [quoteOpen, setQuoteOpen] = useState(
    Boolean(stage === '商务洽谈' || existing?.quoteVersion || existing?.validUntil || existing?.competitor),
  );
  const [currency, setCurrency] = useState(existing?.currency || 'USD');
  const [preferred, setPreferred] = useState(existing?.product || '');
  const [customTitle, setCustomTitle] = useState(existing?.title);
  const choices = data.customers
    .filter(
      (c) =>
        c.pool?.state !== 'public' && (existing?.customerId === c.id || (c.owner && c.status !== '已停联')),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  const customer = choices.find((c) => c.id === cid);
  const open = data.deals.filter(
    (d) => d.id !== existing?.id && d.customerId === cid && !d.stage.startsWith('已'),
  );
  const interests = [customer?.product, ...(customer?.products || [])].filter(
    (p): p is string => !!p && products.includes(p),
  );
  const product =
    preferred || interests.find((p) => !open.some((d) => d.product === p)) || interests[0] || products[0];
  const defaultTitle = customer ? (product + ' · ' + customer.name).slice(0, 120).trim() : '';
  const dealTitle = customTitle ?? defaultTitle;
  const duplicate =
    !closed &&
    open.find(
      (d) =>
        d.product === product &&
        (nameKey(d.title) === nameKey(dealTitle) ||
          (!existing && nameKey(dealTitle) === nameKey(defaultTitle))),
    );
  const title = !existing
    ? request.customerId
      ? '转为商机'
      : '新建商机'
    : request.stage && closed
      ? '确认结单'
      : '编辑商机';
  const created = existing?.created || today;
  function changeStage(next: Stage) {
    if (closed !== next.startsWith('已'))
      setDate(
        next.startsWith('已')
          ? today
          : existing && !existing.stage.startsWith('已')
            ? existing.closeDate
            : '',
      );
    if (next === '商务洽谈') setQuoteOpen(true);
    setStage(next);
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (field: string) => String(form.get(field) || '').trim();
    const title = text('title');
    if (!customer) return setError('请选择可以跟进的客户。');
    if (!existing && !qualifications.includes(text('qualification'))) return setError('请确认客户需求来源。');
    if (duplicate) return;
    if (!title) return setError('请填写商机名称。');
    if (stage === '已失单' && !text('reason')) return setError('请补充失单原因。');
    if (text('validUntil') && text('validUntil') < created) {
      setQuoteOpen(true);
      return setError('报价到期日不能早于商机创建日。');
    }
    const deal: Deal = {
      ...existing,
      id: existing?.id || crypto.randomUUID(),
      customerId: customer.id,
      owner: existing?.owner || customer.owner,
      qualification: existing ? existing.qualification : text('qualification'),
      title,
      stage,
      created,
      currency,
      product,
      value: Number(text('value')),
      closeDate: date,
      quantity: text('quantity') ? Number(text('quantity')) : undefined,
      probability: closed
        ? stage === '已赢单'
          ? 100
          : 0
        : text('probability')
          ? Number(text('probability'))
          : undefined,
      quoteVersion: text('quoteVersion'),
      validUntil: text('validUntil'),
      competitor: text('competitor'),
      reason: closed ? text('reason') : '',
    };
    const deals = existing ? data.deals.map((d) => (d.id === deal.id ? deal : d)) : [deal, ...data.deals];
    const transition = existing && existing.stage !== stage ? existing.stage + ' → ' + stage : stage;
    const summary = [
      title,
      transition,
      !existing && deal.qualification,
      money(deal),
      deal.quantity && deal.quantity + ' 台',
      deal.quoteVersion && '报价 ' + deal.quoteVersion,
      deal.validUntil && '有效至 ' + deal.validUntil,
      deal.reason,
    ]
      .filter(Boolean)
      .join(' · ');
    commit(
      addLog({ ...data, deals }, cid, existing ? '商机变动' : '新建商机', summary),
      existing ? '商机已更新' : '商机已创建',
    );
  }
  return (
    <Modal title={title} close={close}>
      {!choices.length || (request.id && !existing) || (request.customerId && !customer) ? (
        <Empty>
          {request.id ? '商机已不可用，请刷新后重试。' : '请先在客户管理中选择已分配负责人且未停联的客户。'}
        </Empty>
      ) : (
        <form className="editor commercial-editor" onSubmit={save} onChange={() => setError('')}>
          <label>
            关联客户
            <select
              value={cid}
              required
              disabled={!!existing || !!request.customerId}
              onChange={(e) => {
                setCid(e.target.value);
                setPreferred('');
                setCustomTitle(undefined);
              }}
            >
              <option value="">选择公司</option>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            产品
            <select name="product" value={product} onChange={(e) => setPreferred(e.target.value)}>
              {products.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="wide">
            商机名称
            <input
              name="title"
              required
              maxLength={120}
              value={dealTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="如 X60 区域代理首批采购"
            />
          </label>
          {duplicate && (
            <span className="wide late" role="alert">
              该客户已有「{duplicate.title}」。请继续跟进原商机，或为独立项目填写不同名称。
            </span>
          )}
          {!existing ? (
            <label>
              转化依据（必选）
              <select key={cid} name="qualification" required defaultValue="">
                <option value="" disabled>
                  请选择需求来源
                </option>
                {qualifications.map((q) => (
                  <option key={q}>{q}</option>
                ))}
              </select>
            </label>
          ) : (
            <label>
              转化依据
              <input readOnly value={existing.qualification || '历史商机未记录'} />
            </label>
          )}
          <label>
            商机阶段
            <select value={stage} onChange={(e) => changeStage(e.target.value as Stage)}>
              {stages.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {!existing && !requireDate && (
            <p className="wide zone-note">请确认客户有具体需求。金额和预计成交日期可在进入商务洽谈时补录。</p>
          )}
          <label>
            数量（台）
            <input
              type="number"
              name="quantity"
              min="1"
              max="999999"
              step="1"
              placeholder="待确定"
              defaultValue={existing?.quantity}
            />
          </label>
          <label>
            商机总额（{currency}
            {requireAmount && '，必填'}）
            <input
              type="number"
              inputMode="decimal"
              name="value"
              min="0.01"
              max="999999999"
              step="0.01"
              required={requireAmount}
              placeholder={requireAmount ? '填写总额' : '待估'}
              defaultValue={existing?.value || ''}
            />
          </label>
          <label>
            币种
            <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="USD">USD · 美元</option>
              <option value="EUR">EUR · 欧元</option>
              <option value="CNY">CNY · 人民币</option>
            </select>
          </label>
          {existing && currencyOf(existing) !== currency && (
            <p className="wide zone-note">币种已更改，金额不会自动换算，请核对总额后保存。</p>
          )}
          <label>
            {closed ? '结单日期' : '预计成交日期'}
            {requireDate ? '（必填）' : '（选填）'}
            <input
              type="date"
              required={requireDate}
              value={date}
              min={created}
              max={closed ? today : undefined}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          {closed ? (
            <label className="wide" key={stage}>
              {stage === '已失单' ? '失单原因（必填）' : '赢单原因（选填）'}
              <textarea
                name="reason"
                required={stage === '已失单'}
                maxLength={500}
                defaultValue={existing?.stage === stage ? existing.reason : ''}
                placeholder={
                  stage === '已失单' ? '如预算不足、交期不合适或选择了其他供应商' : '记录促成合作的关键因素'
                }
              />
            </label>
          ) : (
            <label className="wide">
              成交概率（%）
              <input
                type="number"
                name="probability"
                min="0"
                max="100"
                step="1"
                placeholder="选填，0 至 100"
                defaultValue={existing?.stage.startsWith('已') ? undefined : existing?.probability}
              />
            </label>
          )}
          <details
            className="wide quote-details"
            open={quoteOpen}
            onToggle={(e) => setQuoteOpen(e.currentTarget.open)}
          >
            <summary>
              <FileText size={15} /> 报价与竞品 <span>选填</span>
            </summary>
            <div>
              <label>
                报价版本
                <input
                  name="quoteVersion"
                  maxLength={40}
                  defaultValue={existing?.quoteVersion}
                  placeholder="如 V2"
                />
              </label>
              <label>
                报价有效至
                <input name="validUntil" type="date" defaultValue={existing?.validUntil} />
              </label>
              <label className="wide">
                竞争品牌
                <input
                  name="competitor"
                  maxLength={120}
                  defaultValue={existing?.competitor}
                  placeholder="填写品牌或竞品型号"
                />
              </label>
            </div>
          </details>
          {error && (
            <span className="wide late" role="alert">
              {error}
            </span>
          )}
          <footer className="wide">
            <small>
              <ShieldCheck size={14} />
              {data.team ? '仅记录商机，不发送报价' : '仅在本机演示'}
            </small>
            <button type="button" className="btn" onClick={close}>
              取消
            </button>
            <button className="btn primary" disabled={!!duplicate}>
              {!existing && request.customerId ? '确认转为商机' : '保存'}
            </button>
          </footer>
        </form>
      )}
    </Modal>
  );
}
