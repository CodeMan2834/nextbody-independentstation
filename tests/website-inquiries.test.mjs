import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import { NextRequest, NextResponse } from 'next/server.js';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(path, dependencies, env = {}) {
  const file = new URL('../src/' + path, import.meta.url);
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, process: { env }, require(name) {
      assert.ok(Object.hasOwn(dependencies, name), name);
      return dependencies[name];
    },
  });
  return exports;
}

test('submission summaries use a separate table, deduplicate and filter without exposing personal fields', async t => {
  const db = createClient({url: 'file::memory:?cache=shared'});
  t.after(() => db.close());
  const store = load('lib/website-inquiries.ts', {
    '@/lib/outreach/store.mjs': { database: () => ({ execute: db.execute.bind(db), batch: db.batch.bind(db), close() {} }) },
  });
  assert.equal((await store.listInquiries(1, '')).total, 0);
  assert.equal((await db.execute("SELECT * FROM sqlite_master WHERE type='table'")).rows.length, 0);
  const data = {
    source:'distributors', country:'United Kingdom', company:"Example's Studio", inquiryType:'Distributor Partnership',
    businessType:'Distributor / Importer', productInterest:'F20', phone:'000000000', fullName:'Test Person',
    email:'qa@example.com', message:'Test message',
  };
  assert.equal(await store.beginInquiry(db, 'a', data), false);
  await store.markNotification(db, 'a', 'failed');
  assert.equal(await store.beginInquiry(db, 'a', data), false);
  await store.markNotification(db, 'a', 'accepted');
  await store.markNotification(db, 'a', 'failed');
  assert.equal(await store.beginInquiry(db, 'a', data), true);
  for (let i=0;i<26;i++) await store.beginInquiry(db, 'b'+i, {...data,source:'contact',inquiryType:'Book a Demo'});
  const partners = await store.listInquiries(1, 'distributors');
  assert.equal(partners.total, 1);
  const [item] = partners.items;
  for (const k of ['country','businessType','inquiryType','source','productInterest','company']) assert.equal(item[k],data[k]);
  assert.equal(item.notification,'accepted');
  const stored = JSON.stringify((await db.execute('SELECT * FROM website_inquiries')).rows);
  for (const k of ['phone','email','fullName','message']) assert.ok(!stored.includes(data[k]));
  assert.equal((await store.listInquiries(1,'')).total, 27);
  assert.equal((await store.listInquiries(2,'contact')).items.length, 1);
  assert.deepEqual((await db.execute("SELECT name FROM sqlite_master WHERE type='table'")).rows.map(t=>t.name),['website_inquiries']);
});

test('inbox denies unauthenticated access before reading the database, validates filters, never caches or returns raw errors', async () => {
  let calls = 0;
  const route = load('app/api/admin/inquiries/route.ts', {
    'next/server': { NextResponse },
    '@/lib/admin-auth': { localEditingAllowed: () => false },
    '@/lib/analytics/session': { ADMIN_COOKIE:'admin', authorised: async token => token === 'verified' },
    '@/lib/website-inquiries': { async listInquiries(page, source) {
      calls++; if(page===2) throw Error('internal');
      return { page, source };
    } },
  });
  const get = (params, cookie='admin=verified') => route.GET(new NextRequest('https://nexbodyfit.com/api/admin/inquiries?'+params,{headers:{cookie}}));
  for (const token of ['', 'nexbody-outreach-intake=verified','admin=expired']) assert.equal((await get('',token)).status,401);
  for (const value of ['page=-1','page=0.5','source=unknown']) assert.equal((await get(value)).status,400);
  assert.equal(calls,0);
  const response = await get('source=distributors');
  assert.match(response.headers.get('cache-control'),/no-store/);
  assert.deepEqual(await response.json(),{page:1,source:'distributors'});
  const error = await get('page=2');
  assert.equal(error.status,503);
  assert.doesNotMatch(await error.text(),/internal/);
});
