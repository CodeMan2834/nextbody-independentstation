import { unzipSync, zipSync } from 'fflate';

export type SheetRow = { line: number; cells: string[] };
export const rowLimit = 100;
const maxFile = 2 * 1024 * 1024;
const maxColumns = 40;

function append(rows: SheetRow[], line: number, cells: string[]) {
  if (!cells.some((value) => value.trim())) return;
  if (rows.length > rowLimit) throw Error('一次最多导入 100 家，请拆分文件。');
  rows.push({ line, cells });
}

// Keep the original line numbers even for empty lines and quoted multiline notes.
export function csvRows(text: string) {
  const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (input.includes('\0')) throw Error('请将文件另存为 CSV UTF-8 或 Excel .xlsx。');
  const rows: SheetRow[] = [];
  let cells: string[] = [];
  let value = '',
    line = 1,
    start = 1,
    quoted = false,
    closed = false;
  for (let i = 0; i <= input.length; i++) {
    const ch = input[i] ?? '\n';
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else {
        value += ch;
        if (ch === '\n') line++;
      }
    } else if (ch === ',' || ch === '\n') {
      if (cells.length >= maxColumns) throw Error('请仅保留模板中的列。');
      cells.push(value);
      value = '';
      closed = false;
      if (ch === '\n') {
        append(rows, start, cells);
        cells = [];
        start = ++line;
      }
    } else if (ch === '"' && !value && !closed) quoted = true;
    else if (closed || ch === '"') throw Error('第 ' + line + ' 行的引号格式有误。');
    else value += ch;
  }
  if (quoted) throw Error('第 ' + start + ' 行缺少结束引号。');
  return rows;
}

const elements = (node: Element | Document, tag: string) => Array.from(node.getElementsByTagNameNS('*', tag));

function workbookRows(bytes: Uint8Array) {
  let size = 0,
    entries = 0;
  const seen = new Set<string>();
  const archive = unzipSync(bytes, {
    filter({ name, originalSize, size: packed }) {
      if (++entries > 256 || seen.has(name) || /vbaProject/i.test(name))
        throw Error('请使用无宏的标准 Excel 文件。');
      seen.add(name);
      // Never unpack media, macros, embedded objects or external references.
      if (
        !/^xl\/(?:worksheets\/[\w.-]+\.xml|sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml\.rels)$/.test(
          name,
        )
      )
        return false;
      size += Math.max(originalSize, packed);
      if (!Number.isSafeInteger(size) || size > 8 * 1024 * 1024)
        throw Error('表格解压后过大，请复制到空白模板再导入。');
      return true;
    },
  });
  function xml(name: string) {
    if (!archive[name]) throw Error('Excel 文件不完整，请从模板重新导入。');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(archive[name]);
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('不支持包含外部声明的 Excel 文件。');
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (elements(doc, 'parsererror').length) throw Error('无法读取 Excel 内容，请检查文件格式。');
    return doc;
  }
  const sheet = elements(xml('xl/workbook.xml'), 'sheet')[0];
  const id =
    sheet?.getAttribute('r:id') ||
    sheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const target = elements(xml('xl/_rels/workbook.xml.rels'), 'Relationship')
    .find((rel) => id && rel.getAttribute('Id') === id && rel.getAttribute('TargetMode') !== 'External')
    ?.getAttribute('Target')
    ?.replace(/^\/?xl\//, '');
  if (!target?.match(/^worksheets\/[\w.-]+\.xml$/)) throw Error('请将客户表放在第一个工作表。');
  const doc = xml('xl/' + target);
  const richText = (node: Element) =>
    elements(node, 't')
      .filter((t) => t.parentElement?.localName !== 'rPh')
      .map((t) => t.textContent)
      .join('');
  const shared = archive['xl/sharedStrings.xml']
    ? elements(xml('xl/sharedStrings.xml'), 'si').map(richText)
    : [];
  const rows: SheetRow[] = [];
  let total = 0;
  for (const row of elements(doc, 'row')) {
    const line = Number(row.getAttribute('r')) || rows.length + 1;
    const cells: string[] = [];
    for (const cell of elements(row, 'c')) {
      const ref = cell.getAttribute('r') || '';
      const type = cell.getAttribute('t');
      const raw = elements(cell, 'v')[0]?.textContent ?? '';
      if (type === 'e' || elements(cell, 'f').length)
        throw Error('第 ' + line + ' 行含有公式或错误值，请粘贴为纯文本。');
      const value = type === 'inlineStr' ? richText(cell) : type === 's' ? shared[Number(raw)] : raw;
      if (value == null) throw Error('第 ' + line + ' 行文本索引有误。');
      if (!value) continue;
      total += value.length;
      if (total > maxFile) throw Error('表格文本过长，请拆分文件。');
      const letters = ref.match(/^([A-Z]+)\d+$/)?.[1];
      const column = letters
        ? [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
        : cells.length;
      if (column >= maxColumns || cells[column] != null) throw Error('第 ' + line + ' 行列数或位置异常。');
      cells[column] = value;
    }
    append(rows, line, cells);
  }
  return rows;
}

export async function readImportFile(file: File) {
  if (!/\.(csv|xlsx)$/i.test(file.name)) throw Error('请选择 .xlsx 或 .csv 文件。');
  if (file.size > maxFile) throw Error('文件超过 2 MB，请拆分后再导入。');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.csv$/i.test(file.name)) {
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder('gb18030', { fatal: true }).decode(bytes);
    }
    return csvRows(text);
  }
  try {
    return workbookRows(bytes);
  } catch (err) {
    if (err instanceof Error && /[\u4e00-\u9fff]/.test(err.message)) throw err;
    throw Error('无法读取 Excel，请使用未加密的 .xlsx 文件。');
  }
}

// Headers come exclusively from the fixed Chinese column list. Format even empty
// cells as text so Excel keeps leading zeros and international phone prefixes.
export function workbookTemplate(headers: string[]) {
  const ns = 'http://schemas.openxmlformats.org/';
  const sheet = ns + 'spreadsheetml/2006/main';
  const office = ns + 'officeDocument/2006/relationships';
  const rels = (items: string) =>
    '<Relationships xmlns="' + ns + 'package/2006/relationships">' + items + '</Relationships>';
  const relation = (id: number, kind: string, dest: string) =>
    '<Relationship Id="rId' + id + '" Type="' + office + '/' + kind + '" Target="' + dest + '"/>';
  const encode = (text: string) => new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8"?>' + text);
  const contentType = (path: string, kind: string) =>
    '<Override PartName="/xl/' +
    path +
    '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.' +
    kind +
    '+xml"/>';
  const cols = headers
    .map(
      (head, i) =>
        '<col min="' +
        (i + 1) +
        '" max="' +
        (i + 1) +
        '" width="' +
        (['公司名称', '官网', '邮箱', '需求', '备注'].includes(head) ? 32 : 18) +
        '" style="0"/>',
    )
    .join('');
  const cells = headers
    .map(
      (head, i) =>
        '<c r="' + String.fromCharCode(65 + i) + '1" s="1" t="inlineStr"><is><t>' + head + '</t></is></c>',
    )
    .join('');
  return zipSync(
    {
      '[Content_Types].xml': encode(
        '<Types xmlns="' +
          ns +
          'package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          contentType('workbook', 'sheet.main') +
          contentType('worksheets/sheet1', 'worksheet') +
          contentType('styles', 'styles') +
          '</Types>',
      ),
      '_rels/.rels': encode(rels(relation(1, 'officeDocument', 'xl/workbook.xml'))),
      'xl/workbook.xml': encode(
        '<workbook xmlns="' +
          sheet +
          '" xmlns:r="' +
          office +
          '"><sheets><sheet name="客户导入" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      'xl/_rels/workbook.xml.rels': encode(
        rels(relation(1, 'worksheet', 'worksheets/sheet1.xml') + relation(2, 'styles', 'styles.xml')),
      ),
      'xl/styles.xml': encode(
        '<styleSheet xmlns="' +
          sheet +
          '">' +
          '<fonts count="2"><font><sz val="11"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/></font></fonts>' +
          '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
          '<fill><patternFill patternType="solid"><fgColor rgb="FF403198"/></patternFill></fill></fills>' +
          '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
          '<cellXfs count="2"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
          '<xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>' +
          '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
      ),
      'xl/worksheets/sheet1.xml': encode(
        '<worksheet xmlns="' +
          sheet +
          '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
          '<cols>' +
          cols +
          '</cols><sheetData><row r="1" ht="24" customHeight="1">' +
          cells +
          '</row></sheetData></worksheet>',
      ),
    },
    { level: 0 },
  );
}
