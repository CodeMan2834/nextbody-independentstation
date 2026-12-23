import { useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { Modal } from './Shared';
import { eligibleOwners } from './customer';
import type { Customer, Data } from './model';
import { readImportFile, workbookTemplate, type SheetRow } from './bulk-import-file';
import { headers, previewImport } from './bulk-import';
import './bulk-import.css';

type Props = {
  data: Data;
  onClose: () => void;
  onImport: (customers: Customer[]) => Promise<void>;
};

function download(operations = false) {
  const blob = new Blob([new Uint8Array(workbookTemplate(headers(operations)))], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'NEXBODY-客户导入模板.xlsx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

export function BulkImport({ data, onClose, onImport }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const owners = eligibleOwners(data);
  const assign = data.operationsOnly || data.canManage !== false;
  const [owner, setOwner] = useState(() => (assign ? '' : data.user || ''));
  const [sheet, setSheet] = useState<{ name: string; rows: SheetRow[] }>();
  const [error, setError] = useState('');
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [busy, setBusy] = useState<'loading' | 'saving' | ''>('');
  const { items, parsingError } = useMemo(() => {
    try {
      const items = sheet ? previewImport(sheet.rows, data, owner) : [];
      // Leave space for the operation envelopes in the CRM API's 2 MB JSON limit.
      if (
        items.length &&
        !items.some((row) => row.errors.length) &&
        new Blob([JSON.stringify(items.map((row) => row.customer))]).size > 1950000
      )
        return { items: [], parsingError: '资料内容过长，请拆分成较小的文件。' };
      return { items };
    } catch (err) {
      return { items: [], parsingError: err instanceof Error ? err.message : '请检查文件内容。' };
    }
  }, [sheet, data, owner]);
  const invalid = items.filter((item) => item.errors.length);
  const ready = items.length > 0 && !invalid.length && !busy;
  const shown = onlyErrors && invalid.length ? invalid : items;

  async function read(file?: File) {
    if (!file || busy) return;
    setSheet(undefined);
    setBusy('loading');
    setOnlyErrors(false);
    setError('');
    try {
      setSheet({ name: file.name, rows: await readImportFile(file) });
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取失败，请换用模板。');
    } finally {
      setBusy('');
    }
  }
  async function save() {
    if (!ready) return;
    setBusy('saving');
    setError('');
    try {
      await onImport(items.map((item) => item.customer));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败，请稍后重试。');
      setBusy('');
    }
  }
  return (
    <Modal
      title="批量导入客户"
      close={() => {
        if (!busy) onClose();
      }}
    >
      <div className="bulk-import">
        <div className="bi-line">
          <div>
            <b>每行填写一家客户，最多 100 家</b>
            <p>必填公司名称、国家/地区、客户类型。多个意向产品用逗号分隔，如 X60, F20。</p>
          </div>
          <button className="btn" onClick={() => download(data.operationsOnly)} disabled={!!busy}>
            <Download size={15} />
            下载 Excel 模板
          </button>
        </div>
        <input
          type="file"
          ref={input}
          hidden
          accept=".xlsx,.csv"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            void read(file);
          }}
        />
        <button
          className="bi-file"
          disabled={!!busy}
          onClick={() => input.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void read(e.dataTransfer.files[0]);
          }}
        >
          {sheet ? <FileSpreadsheet size={24} /> : <Upload size={22} />}
          <span>
            <b>{busy === 'loading' ? '读取中…' : sheet?.name || '选择文件或拖到这里'}</b>
            <small>
              {sheet ? '点击重新选择文件' : 'Excel (.xlsx) 或 CSV · 最大 2 MB · 仅读取首张工作表'}
            </small>
          </span>
        </button>
        {assign ? (
          <label className="bi-owner">
            默认负责人
            <select
              disabled={!!busy}
              value={owner}
              onChange={(e) => {
                setOwner(e.target.value);
                setError('');
              }}
            >
              <option value="">请选择</option>
              {owners.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <small>仅用于表内未填负责人的客户。</small>
          </label>
        ) : (
          <p>导入的客户归 {data.user} 跟进。</p>
        )}
        {items.length > 0 && (
          <>
            <div className="bi-line" aria-live="polite">
              <b>
                预览 {items.length} 家 · {items.length - invalid.length} 家通过校验
              </b>
              {invalid.length > 0 && (
                <label className="bi-warning">
                  <input
                    type="checkbox"
                    checked={onlyErrors}
                    onChange={(e) => setOnlyErrors(e.target.checked)}
                  />{' '}
                  只看待修正的 {invalid.length} 行
                </label>
              )}
            </div>
            <div className="bi-preview" tabIndex={0} role="region" aria-label="客户预览">
              <table>
                <thead>
                  <tr>
                    {[
                      '行号',
                      '公司名称',
                      '校验结果',
                      '负责人',
                      '国家/地区',
                      '客户类型',
                      '邮箱',
                      '官网',
                      '联系人',
                      '电话',
                      '意向产品',
                      '来源',
                      '城市',
                      '职位',
                      ...(data.operationsOnly ? [] : ['等级', '意向', '标签', '需求', '备注']),
                    ].map((label) => (
                      <th key={label}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map(({ line, customer: c, errors }) => (
                    <tr key={line}>
                      <td>{line}</td>
                      <td>{c.name || '—'}</td>
                      <td className={errors.length ? 'bi-warning' : 'bi-valid'}>
                        {errors.join('，') || '通过'}
                      </td>
                      {[
                        c.owner,
                        c.country,
                        c.type,
                        c.email,
                        c.domain,
                        c.contact,
                        c.phone,
                        c.products?.join('、'),
                        c.source,
                        c.city,
                        c.contacts?.[0]?.title,
                        ...(data.operationsOnly
                          ? []
                          : [c.grade, c.intent, c.tags?.join('、'), c.requirements, c.summary]),
                      ].map((value, i) => (
                        <td key={i}>{value || '—'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {(error || parsingError) && (
          <div className="bi-alert" role="alert">
            {error || parsingError}
          </div>
        )}
        <div className="bi-line bi-actions">
          <p>
            {invalid.length
              ? '请修正标注的行后重新上传，或补选负责人。'
              : '仅新增客户，不覆盖已有档案，不会触发发信。'}
          </p>
          <div>
            <button className="btn" onClick={onClose} disabled={!!busy}>
              取消
            </button>
            <button className="btn primary" disabled={!ready} onClick={save}>
              {busy === 'saving'
                ? '正在导入…'
                : '确认导入' + (items.length ? ' ' + items.length + ' 家' : '')}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
