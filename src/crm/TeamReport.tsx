import { useMemo, useState, type ReactNode } from 'react';
import {
  CalendarDays,
  ChevronRight,
  ArrowUpRight,
  Info,
  MessagesSquare,
  UsersRound,
  BriefcaseBusiness,
  Trophy,
} from 'lucide-react';
import { shift, type Props } from './model';
import { Avatar, Empty, Mark, Modal } from './Shared';
import { money, totalsByCurrency } from './Commercial';
import { average, duration, rate, teamReport, type Entry, type Metric, type Row } from './teamReportData';
import './team-report.css';

const labels: Record<Metric, string> = {
  created: '新增客户',
  qualified: '有效回复',
  newDeals: '新增商机',
  converted: '新客转商机',
  pipeline: '当前在谈金额',
  won: '赢单',
  lost: '失单',
  overdue: '当前逾期',
  response: '首次回信耗时',
  returned: '回收客户',
  assigned: '重新分配',
  revived: '重新激活',
};

const glossary = [
  [
    '新增客户与转化率',
    '按建档日期和初始负责人统计。转化率为本期新增客户中，截至今天已建立商机的客户占比。每家只计一次。',
  ],
  [
    '有效回复',
    '按本期首次记录的有效沟通统计客户数。缺少沟通记录时，采用标记为有效回复的商机创建日期。普通来信和自动回执不单独计入。',
  ],
  [
    '新增商机与赢单',
    '新增看商机创建日期，赢单和失单看结单日期。赢单率为赢单数除以本期结单数。按商机创建负责人归属。',
  ],
  [
    '当前在谈与逾期',
    '按当前负责人统计，不受周期筛选影响。在谈金额按币种分别汇总，未报价的商机另列。逾期指跟进日期早于今天的客户，排除公海和已停联。',
  ],
  [
    '首次回信耗时',
    '本期收到客户第一封来信后，销售首次回信的平均自然用时。按发信人归属，仅纳入有完整收发时间且未关联退信的样本。',
  ],
  [
    '公海流转',
    '回收计入原负责人，分配计入接手人。重新激活指本期分配后、下一次转交或回收前出现有效沟通。每次分配最多计一次激活。',
  ],
  [
    '历史数据',
    '缺少历史负责人时，依次参考公海流转记录和现负责人。仍无法归属的记录列入待确认。横线表示没有足够样本。',
  ],
];

function amounts(records: Entry[]) {
  if (!records.length) return '—';
  const deals = records.flatMap((r) => (r.deal && r.deal.value > 0 ? [r.deal] : []));
  return (
    <span className="tr-amounts">
      {totalsByCurrency(deals).map(({ code, amount }) => (
        <span key={code}>
          <small>{code}</small> {amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}
        </span>
      ))}
      {deals.length < records.length && <small>{records.length - deals.length} 笔待报价</small>}
    </span>
  );
}

function ratio(value: number, total: number) {
  if (!total) return '—';
  const pct = rate(value, total);
  return (
    <span className="tr-ratio" title={value + ' / ' + total}>
      {pct}
      <span aria-hidden="true">
        <i style={{ width: pct }} />
      </span>
    </span>
  );
}
type Selection = { name: string; key: Metric };
export default function TeamReport({ p }: { p: Props }) {
  if (!p.canManage) return null;
  return <AdminReport p={p} />;
}
function AdminReport({ p }: { p: Props }) {
  const [days, setDays] = useState(30);
  const [help, setHelp] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const { today, customers, deals, members } = p;
  const from = days === 0 ? today.slice(0, 8) + '01' : shift(today, 1 - days);
  const { rows, team } = useMemo(
    () => teamReport({ customers, deals, members }, from, today),
    [customers, deals, members, from, today],
  );
  const allRows = [...rows, team];
  const details = selection ? allRows.find((r) => r.name === selection.name)?.[selection.key] : null;
  function metric(row: Row, key: Metric, content: ReactNode = row[key].length) {
    if (!row[key].length) return <span className="tr-muted">{content}</span>;
    return (
      <button
        className={'tr-value ' + key}
        aria-label={row.name + ' · ' + labels[key] + ' · ' + row[key].length + ' 条'}
        onClick={() => setSelection({ name: row.name, key })}
      >
        {content}
      </button>
    );
  }
  function person(r: Row) {
    return (
      <th scope="row">
        {r === team ? (
          '全团队'
        ) : (
          <span className="tr-person">
            <Avatar name={r.name} size={26} />
            {r.name}
          </span>
        )}
      </th>
    );
  }
  const cards = [
    {
      key: 'created',
      Icon: UsersRound,
      caption: '转商机 ' + rate(team.converted.length, team.created.length),
    },
    { key: 'qualified', Icon: MessagesSquare, caption: '按客户去重' },
    { key: 'newDeals', Icon: BriefcaseBusiness, caption: '当前在谈 ' + team.pipeline.length + ' 笔' },
    {
      key: 'won',
      Icon: Trophy,
      caption: '赢单率 ' + rate(team.won.length, team.won.length + team.lost.length),
    },
  ] as const;
  return (
    <section className="tr-view" aria-label="全团队业绩">
      <div className="tr-controls">
        <span>
          <CalendarDays size={15} />
          {from} 至 {today} · 北京时间
        </span>
        <div role="group" aria-label="统计周期">
          {[7, 30, 90, 0].map((n) => (
            <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>
              {n ? '近 ' + n + ' 天' : '本月'}
            </button>
          ))}
        </div>
        <button className="tr-help" onClick={() => setHelp(true)}>
          <Info size={15} />
          统计口径
        </button>
      </div>
      <div className="tr-strip">
        {cards.map(({ key, Icon, caption }) => (
          <button
            key={key}
            className={'tr-kpi ' + key}
            onClick={() => setSelection({ name: team.name, key })}
          >
            <span>
              <Icon size={17} />
              {labels[key]}
              <ArrowUpRight size={15} />
            </span>
            <strong>{team[key].length}</strong>
            <small>{caption}</small>
          </button>
        ))}
      </div>
      {!rows.length ? (
        <Empty>选定周期暂无业绩记录</Empty>
      ) : (
        <>
          <article className="tr-panel tr-main">
            <header>
              <h2>销售业绩对比</h2>
              <p>按新增商机排序 · 点击数字查看明细</p>
            </header>
            <table aria-label="销售业绩对比">
              <thead>
                <tr>
                  <th>负责人</th>
                  {[
                    '新增客户',
                    '有效回复',
                    '新增商机',
                    '新客转化率',
                    '赢单',
                    '失单',
                    '赢单率',
                    '当前在谈金额',
                  ].map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {allRows.map((r) => (
                  <tr key={r.name}>
                    {person(r)}
                    <td data-label="新增客户">{metric(r, 'created')}</td>
                    <td data-label="有效回复">{metric(r, 'qualified')}</td>
                    <td data-label="新增商机">{metric(r, 'newDeals')}</td>
                    <td data-label="新客转化率">
                      {metric(r, 'converted', ratio(r.converted.length, r.created.length))}
                    </td>
                    <td data-label="赢单">{metric(r, 'won')}</td>
                    <td data-label="失单">{metric(r, 'lost')}</td>
                    <td data-label="赢单率">{ratio(r.won.length, r.won.length + r.lost.length)}</td>
                    <td data-label="当前在谈金额">{metric(r, 'pipeline', amounts(r.pipeline))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </article>
          <div className="tr-pair">
            <article className="tr-panel">
              <header>
                <h2>跟进时效</h2>
                <p>逾期按当前客户数统计</p>
              </header>
              <table aria-label="跟进时效">
                <thead>
                  <tr>
                    <th>负责人</th>
                    <th>平均首次回信</th>
                    <th>样本数</th>
                    <th>当前逾期</th>
                  </tr>
                </thead>
                <tbody>
                  {allRows.map((r) => (
                    <tr key={r.name}>
                      {person(r)}
                      <td>{metric(r, 'response', average(r.response))}</td>
                      <td>{r.response.length}</td>
                      <td>{metric(r, 'overdue')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </article>
            <article className="tr-panel">
              <header>
                <h2>公海流转</h2>
                <p>按流转次数统计</p>
              </header>
              <table aria-label="公海流转">
                <thead>
                  <tr>
                    <th>负责人</th>
                    <th>回收</th>
                    <th>分配</th>
                    <th>激活</th>
                    <th>激活率</th>
                  </tr>
                </thead>
                <tbody>
                  {allRows.map((r) => (
                    <tr key={r.name}>
                      {person(r)}
                      <td>{metric(r, 'returned')}</td>
                      <td>{metric(r, 'assigned')}</td>
                      <td>{metric(r, 'revived')}</td>
                      <td>{rate(r.revived.length, r.assigned.length)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </article>
          </div>
        </>
      )}
      {help && (
        <Modal title="团队业绩 · 统计口径" close={() => setHelp(false)}>
          <dl className="tr-glossary">
            {glossary.map(([term, definition]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{definition}</dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
      {selection && (
        <Modal
          title={selection.name + ' · ' + labels[selection.key] + '（' + (details?.length || 0) + '）'}
          close={() => setSelection(null)}
        >
          {details?.length ? (
            <div className="tr-list">
              {[...details]
                .sort((a, b) => b.day.localeCompare(a.day))
                .map(({ customer, day, owner, note, deal, minutes }, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      setSelection(null);
                      p.openCustomer(customer.id);
                    }}
                  >
                    <Mark name={customer.name} />
                    <span>
                      <b>{customer.name}</b>
                      <small>{[owner, customer.country, note].filter(Boolean).join(' · ')}</small>
                    </span>
                    <span>
                      {deal
                        ? deal.value > 0
                          ? money(deal)
                          : '待报价'
                        : minutes !== undefined
                          ? duration(minutes)
                          : null}
                      <small>{day || '无日期'}</small>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                ))}
            </div>
          ) : (
            <Empty>暂无匹配记录</Empty>
          )}
        </Modal>
      )}
    </section>
  );
}
