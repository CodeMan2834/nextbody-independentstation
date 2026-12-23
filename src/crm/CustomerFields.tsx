import { useState } from 'react';
import { Check, Plus, Trash2, UserRound } from 'lucide-react';
import { products, type Contact, type Customer, type Data } from './model';
import { blankContact, contactList, eligibleOwners, grades, intents, productList } from './customer';

// Older browsers can still select a time zone already used by the team.
const intl: typeof Intl & { supportedValuesOf?: (key: 'timeZone') => string[] } = Intl;
const zones = intl.supportedValuesOf?.('timeZone');

function choices(list: string[]) {
  return [...new Set(list)].map((value) => (
    <option value={value} key={value}>
      {value || '未分配'}
    </option>
  ));
}

function Contacts({ c, approve }: { c?: Customer; approve: boolean }) {
  const [entries, setEntries] = useState(() => {
    const all = contactList(c);
    return (all.length ? all : [blankContact()]).map((person, i) => ({ person, key: String(i) }));
  });
  return (
    <div className="wide contact-editor">
      {entries.map(({ key, person }, index) => {
        function field(title: string, name: keyof Contact, type = 'text') {
          return (
            <label>
              {title}
              <input
                type={type}
                maxLength={name === 'linkedin' ? 400 : 160}
                name={key + '.' + name}
                defaultValue={person[name]}
                onChange={
                  name === 'email'
                    ? (e) => {
                        const box = e.currentTarget.form?.elements.namedItem(key + '.approve');
                        if (box instanceof HTMLInputElement) box.checked = false;
                      }
                    : undefined
                }
              />
            </label>
          );
        }
        return (
          <section key={key}>
            <input type="hidden" name="contactKey" value={key} />
            <div className="wide contact-tools">
              <UserRound size={15} />
              <b>{index ? '联系人 ' + (index + 1) : '主要联系人'}</b>
              {index > 0 && (
                <button
                  type="button"
                  className="textlink"
                  onClick={() => setEntries([entries[index], ...entries.filter((row) => row.key !== key)])}
                >
                  设为主要
                </button>
              )}
              {entries.length > 1 && (
                <button
                  type="button"
                  className="iconbtn"
                  aria-label={'移除联系人 ' + (index + 1)}
                  onClick={() => setEntries(entries.filter((row) => row.key !== key))}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
            {field('联系人', 'name')}
            {field('邮箱', 'email', 'email')}
            {approve && (
              <label className="wide task-check">
                <input
                  name={key + '.approve'}
                  type="checkbox"
                  defaultChecked={!!c?.approvedEmails?.includes(person.email.toLowerCase())}
                />
                已核实此邮箱归属，允许关联 Ling 邮箱中的未匹配往来
              </label>
            )}
            {field('电话', 'phone', 'tel')}
            <label>
              决策角色
              <input
                name={key + '.role'}
                list="crm-roles"
                maxLength={60}
                defaultValue={person.role}
                placeholder="选择或输入角色"
              />
            </label>
            <details className="wide customer-more">
              <summary>职位、WhatsApp 和 LinkedIn</summary>
              <div>
                {field('职位', 'title')}
                {field('WhatsApp', 'whatsapp', 'tel')}
                {field('LinkedIn', 'linkedin')}
              </div>
            </details>
          </section>
        );
      })}
      <datalist id="crm-roles">
        {choices(['决策人', '采购负责人', '技术评估', '日常对接人', '财务负责人'])}
      </datalist>
      <button
        type="button"
        className="textlink add-contact"
        disabled={entries.length >= 50}
        onClick={() => {
          setEntries([...entries, { key: crypto.randomUUID(), person: blankContact() }]);
        }}
      >
        <Plus size={15} /> 添加联系人
      </button>
    </div>
  );
}

export function OwnerField({
  data,
  current,
  initial,
  hint,
}: {
  data: Data;
  current?: string;
  initial?: string;
  hint?: boolean;
}) {
  const allowed = eligibleOwners(data, current);
  const locked = data.operationsOnly ? current !== undefined : data.canManage === false;
  const [value, setValue] = useState(
    current ?? (data.operationsOnly ? '' : allowed.includes(initial || '') ? initial : allowed[0]) ?? '',
  );
  return (
    <label>
      负责人
      <select
        name="owner"
        value={value}
        disabled={locked}
        required={data.operationsOnly}
        onChange={(e) => setValue(e.target.value)}
      >
        {data.operationsOnly && !locked && <option value="">请选择负责人</option>}
        {choices(locked || data.operationsOnly ? allowed : hint && !current ? ['', ...allowed] : allowed)}
      </select>
      {hint && current != null && current !== value && (
        <small className="owner-note">保存后转交给{value || '未分配池'}，请核对未完成任务和后续会议。</small>
      )}
    </label>
  );
}

export function CustomerFields({ c, owner, data }: { c?: Customer; owner: string; data: Data }) {
  const [selected, setSelected] = useState(() => productList(c));
  return (
    <>
      <label className="wide">
        公司名称
        <input required name="name" autoFocus maxLength={120} defaultValue={c?.name} />
      </label>
      <label>
        国家 / 地区
        <input required name="country" maxLength={80} defaultValue={c?.country} placeholder="例如 阿联酋" />
      </label>
      <OwnerField current={c?.owner} initial={owner} data={data} hint />
      <label>
        客户类型
        <input
          name="type"
          required
          maxLength={80}
          list="crm-customer-types"
          defaultValue={c?.type || '器材经销商'}
        />
        <datalist id="crm-customer-types">
          {choices(['器材经销商', '区域代理商', '终端客户', 'OEM / ODM', '医疗机构', '健身连锁', '科研机构'])}
        </datalist>
      </label>
      <label>
        来源
        <select name="source" defaultValue={c?.source || '手动录入'}>
          {choices([
            '手动录入',
            '官网询盘',
            'Dot 拓客',
            '展会',
            '广告',
            '转介绍',
            ...(c?.source ? [c.source] : []),
          ])}
        </select>
      </label>
      {!data.operationsOnly && (
        <>
          <label>
            客户等级
            <select name="grade" defaultValue={c?.grade || '未评级'}>
              {choices(grades)}
            </select>
          </label>
          <label>
            客户意向
            <select name="intent" defaultValue={c?.intent || '未知'}>
              {choices(intents)}
            </select>
          </label>
        </>
      )}
      <div className="wide product-picker" role="group" aria-label="意向产品">
        <div>
          意向产品 <small>{data.operationsOnly ? '可多选' : '可多选，首选产品用于新商机'}</small>
        </div>
        <div>
          {[...new Set([...products, ...productList(c)])].map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={selected.includes(value)}
              onClick={() =>
                setSelected(
                  selected.includes(value) ? selected.filter((p) => p !== value) : [...selected, value],
                )
              }
            >
              {selected.includes(value) && <Check size={13} />} {value}
            </button>
          ))}
          {selected.map((value) => (
            <input key={value} name="product" type="hidden" value={value} />
          ))}
        </div>
      </div>
      <Contacts c={c} approve={!!data.canManage} />
      <label>
        公司官网
        <input
          name="domain"
          maxLength={253}
          defaultValue={c?.domain}
          placeholder="example.com"
          readOnly={!!c && c.domain === c.id}
        />
      </label>
      <label>
        所在时区
        <select name="zone" defaultValue={c?.zone || ''}>
          <option value="">待确认</option>
          {choices(
            [
              c?.zone || '',
              'UTC',
              'Asia/Shanghai',
              ...(zones ?? data.customers.map((item) => item.zone || '')),
            ]
              .filter(Boolean)
              .sort(),
          )}
        </select>
      </label>
      {!data.operationsOnly && (
        <label className="wide">
          标签
          <input
            name="tags"
            maxLength={180}
            defaultValue={c?.tags?.join('，')}
            placeholder="例如 中东展会，样机试用"
          />
        </label>
      )}
      <details className="wide customer-more profile-extra">
        <summary>{data.operationsOnly ? '城市和公司规模' : '补充公司资料和采购需求'}</summary>
        <div>
          <label>
            城市
            <input name="city" maxLength={100} defaultValue={c?.city} />
          </label>
          <label>
            公司规模
            <input name="scale" maxLength={100} placeholder="例如 20 家门店" defaultValue={c?.scale} />
          </label>
          {!data.operationsOnly && (
            <>
              <label className="wide">
                采购与合作需求
                <textarea
                  name="requirements"
                  maxLength={2000}
                  placeholder="预计采购数量、预算、时间或代理区域"
                  defaultValue={c?.requirements}
                />
              </label>
              <label className="wide">
                客户背景
                <textarea name="summary" maxLength={10000} defaultValue={c?.summary} />
              </label>
            </>
          )}
        </div>
      </details>
    </>
  );
}
