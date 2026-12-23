import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { unzipSync, zipSync } from 'fflate';

const { outputFiles } = buildSync({
  stdin: {
    contents: "export * from './bulk-import';export * from './bulk-import-file';",
    resolveDir: fileURLToPath(new URL('../src/crm/', import.meta.url)),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { csvRows, readImportFile, previewImport, headers, workbookTemplate } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
);

const sales = { canManage: false, user: 'Ada', customers: [] };
const operations = { ...sales, user: 'Operator', operationsOnly: true, profileOwners: ['Ada'] };
const manager = {
  ...sales,
  canManage: true,
  members: [
    { name: 'Ada', active: true, role: 'sales' },
    { name: 'Operator', active: true, role: 'operations' },
    { name: 'Eva', active: false, role: 'sales' },
  ],
};
const prefix = '公司名称,国家/地区,客户类型,';
test('CSV retains line numbers, escaped quotes, phone signs and quoted product lists', async () => {
  const text =
    '\uFEFF' +
    prefix +
    '意向产品,电话,邮箱,备注\r\n\r\n"Acme, Inc.",UK,经销商,"x60,OneScan",+44123,sales@acme.test,"say ""Hello""\r\nnext"\r\nOther,UK,门店,,,other@test.net,';
  const file = new File([text], 'customers.csv');
  const rows = await readImportFile(file);
  const items = previewImport(rows, sales, 'Ada');
  assert.deepEqual(
    items.map((item) => item.line),
    [3, 5],
  );
  assert.deepEqual(
    items.flatMap((item) => item.errors),
    [],
  );
  const c = items[0].customer;
  assert.equal(c.name, 'Acme, Inc.');
  assert.deepEqual(c.products, ['X60', 'OneScan']);
  assert.equal(c.phone, '+44123');
  assert.equal(c.contacts[0].email, 'sales@acme.test');
  assert.equal(c.summary, 'say "Hello"\nnext');
  assert.deepEqual(c.approvedEmails, []);
  assert.equal(c.status, '待首次联系');
  assert.equal(sales.customers.length, 0);
});
test('checks normalized names, sites and secondary email against existing records and within a file', () => {
  const data = {
    ...sales,
    customers: [
      { name: 'Ex  Ltd', status: '已停联', contacts: [{ email: 'one@ex.test' }, { email: 'two@ex.test' }] },
    ],
  };
  const items = previewImport(
    csvRows(
      prefix +
        '官网,邮箱\nＥＸ Ltd,US,机构,,\nNew,US,机构,https://www.site.test/path,\nThird,UK,机构,site.test,\nOther,UK,机构,,TWO@EX.test\nMore,UK,机构,,a@b.test\nAnother,UK,机构,,A@b.test',
    ),
    data,
    'Ada',
  );
  assert.match(items[0].errors[0], /公司名称.*已停联/);
  assert.deepEqual(items[1].errors, []);
  assert.match(items[2].errors[0], /官网.*第 3 行/);
  assert.match(items[3].errors[0], /邮箱.*已有客户/);
  assert.match(items[5].errors[0], /邮箱.*第 6 行/);
});
test('checks role ownership and rejects sales-only fields on operations import', () => {
  const rows = csvRows(
    prefix + '负责人,客户等级\nA,DE,机构,Operator,\nB,UK,机构,Eva,\nC,UK,机构,,\nD,UK,机构,Ada,S',
  );
  for (const data of [manager, operations, sales]) {
    const items = previewImport(rows, data, 'Ada');
    assert.ok(items[0].errors.length && items[1].errors.length);
    assert.equal(items[2].customer.owner, 'Ada');
    assert.deepEqual(items[2].errors, []);
    assert.equal(items[3].errors.length, data.operationsOnly ? 1 : 0);
  }
  assert.match(previewImport(rows, operations, '')[2].errors[0], /负责人/);
});
test('rejects malformed files, unknown headers, formulas and oversize imports', async () => {
  assert.throws(() => csvRows('"invalid'), /引号/);
  const batch = prefix + '邮箱\n' + 'A,UK,机构,\n'.repeat(100);
  assert.equal(csvRows(batch).length, 101);
  assert.throws(() => csvRows(batch + 'B,UK,机构,'), /100/);
  assert.throws(() => previewImport(csvRows('公司,公司\nX,Y'), sales, 'Ada'), /重复/);
  assert.throws(() => previewImport(csvRows('公司,错误列\nX,Y'), sales, 'Ada'), /表头/);
  assert.throws(() => previewImport(csvRows('公司\nX'), sales, 'Ada'), /必填/);
  const [bad] = previewImport(
    csvRows(prefix + '邮箱,官网,备注\nX,,客户,bad,not-a-domain,=1+1'),
    sales,
    'Ada',
  );
  assert.equal(bad.errors.length, 4);
  await assert.rejects(() => readImportFile(new File(['xx'], 'x.xls')), /xlsx/);
  await assert.rejects(
    () => readImportFile(new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'x.csv')),
    /2 MB/,
  );
  await assert.rejects(
    () => readImportFile(new File([zipSync({ 'xl/vbaProject.bin': new Uint8Array() })], 'x.xlsx')),
    /宏/,
  );
  await assert.rejects(
    () =>
      readImportFile(
        new File([zipSync({ 'xl/sharedStrings.xml': new Uint8Array(9 * 1024 * 1024) })], 'x.xlsx'),
      ),
    /解压/,
  );
});
test('Excel templates contain only relevant headers and no customer data', () => {
  for (const operations of [true, false]) {
    const files = unzipSync(workbookTemplate(headers(operations)));
    const text = new TextDecoder().decode(files['xl/worksheets/sheet1.xml']);
    assert.match(text, /公司名称/);
    assert.match(text, /负责人/);
    assert.equal(text.includes('客户等级'), !operations);
    assert.equal(text.match(/<row /g).length, 1);
  }
});
