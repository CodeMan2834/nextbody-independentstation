import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import * as zod from 'zod';
import * as crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const testDirectory = path.dirname(fileURLToPath(import.meta.url));

const inquiry = {
  fullName: 'Test Customer', email: 'customer@example.com', phone: '+12025550123',
  company: 'Test Company', country: 'Other', message: '<script>test</script>',
  source: 'contact', inquiryType: 'Product Inquiry', businessType: 'Gym / Fitness Center',
};

function setup({ env = {}, response = { data: { id: 'test-id' }, error: null }, fail = false, analyticsFail = false, storeFail = false } = {}) {
  const calls = [];
  const rows = new Map(), keys = [], paths = [];
  const analyticsCalls = [];
  const logs = [];
  const environment = { NODE_ENV: 'production', RESEND_API_KEY: 'test-key', EMAIL_FROM: 'NEXBODY <inquiry@example.com>', EMAIL_TO: 'sales@example.com', ...env };
  class FakeResend {
    emails = { send: async (payload, options) => {
      keys.push(options.idempotencyKey);
      calls.push(payload);
      if (fail) throw new Error('Network unavailable');
      return response;
    } };
  }
  function load(relativePath, dependencies) {
    const filename = path.join(testDirectory, '..', relativePath);
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const testModule = { exports: {} };
    vm.runInNewContext(compiled, {
      exports: testModule.exports, module: testModule,
      require: (name) => {
        if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
        return dependencies[name];
      },
      process: { env: environment },
      console: { error: (...values) => logs.push(values.join(' ')), log: (...values) => logs.push(values.join(' ')) },
    }, { filename });
    return testModule.exports;
  }
  const email = load('src/lib/email.ts', { resend: { Resend: FakeResend }, '@/lib/site-config': { siteConfig: { contactEmail: 'current@example.com' } } });
  const action = load('src/actions/submit-inquiry.ts', {
    zod, 'node:crypto': crypto, '@/lib/email':email, '@/lib/inquiry-options':load('src/lib/inquiry-options.ts',{}),
    '@/lib/outreach/store.mjs': {database: () => ({close(){}})},
    '@/lib/website-inquiries': {
      async beginInquiry(db,id) {
        if(storeFail) throw Error('offline');
        if(rows.get(id)==='accepted') return true;
        rows.set(id,'pending');
        return false;
      },
      async markNotification(db,id,state){rows.set(id,state);}
    },
    '@/lib/analytics/inquiry': {recordSuccessfulInquiry:async(id,path)=>{analyticsCalls.push(id);paths.push(path);if(analyticsFail)throw Error("Stats database unavailable");}},
  });
  return { ...action, calls, logs, analyticsCalls, paths, rows, keys };
}

test('both classifications, escaped values and source are included, with one notification per unchanged submission',async()=>{
  const app=setup(), key=crypto.randomUUID();
  const data={...inquiry,source:'distributors',country:'Germany',inquiryType:'Distributor Partnership',businessType:'Distributor / Importer'};
  for(let i=0;i<2;i++)assert.equal((await app.submitInquiry(data,'optional-analytics',key)).success,true);
  assert.equal(app.calls.length,1);
  assert.deepEqual(app.paths,['/distributors']);
  const [id]=app.rows.keys();
  assert.equal(app.rows.get(id),'accepted');
  assert.equal(app.keys[0],'website-inquiry/'+id);
  assert.ok(app.calls[0].subject.includes(id.slice(0,10).toUpperCase()));
  for(const field of ['Inquiry Type','Business Type','Germany',data.inquiryType,data.businessType]) assert.ok(app.calls[0].html.includes(field));
  assert.equal((await app.submitInquiry({...inquiry,inquiryType:'Technical & Integration Inquiry'},undefined,key)).success,true);
  assert.equal(app.calls.length,2);
  assert.ok(app.calls[1].html.includes('Technical &amp; Integration Inquiry'));
  assert.notEqual(app.keys[0],app.keys[1]);
  assert.equal(app.paths[1],'/contact');
});

test('only recognized types and regions can reach either channel',async()=>{
  const app=setup();
  for(const changes of [{source:'other'},{businessType:' '},{inquiryType:undefined},{source:'distributors'},{country:'Fake country'},{productInterest:'Other product'}]){
    assert.equal((await app.submitInquiry({...inquiry,...changes})).success,false);
  }
  assert.equal(app.rows.size,0);assert.equal(app.calls.length,0);
});

test('failed notifications stay unconfirmed and database failure preserves the mailbox fallback',async()=>{
  const failed=setup({fail:true});
  assert.equal((await failed.submitInquiry(inquiry)).success,false);
  assert.deepEqual([...failed.rows.values()],['failed']);
  const fallback=setup({storeFail:true});
  assert.equal((await fallback.submitInquiry(inquiry)).success,true);
  assert.equal(fallback.calls.length,1);assert.equal(fallback.rows.size,0);
  assert.ok(!fallback.logs.join('').includes(inquiry.email));
});

test('missing API key returns failure without logging customer data or sending', async () => {
  for (const mode of ['production', 'development']) {
    const app = setup({ env: { NODE_ENV: mode, RESEND_API_KEY: '' } });
    assert.equal((await app.submitInquiry(inquiry)).success, false);
    assert.equal(app.calls.length, 0);
    assert.ok(!app.logs.join('').includes(inquiry.email));
  }
});

test('the CMS contact is used even when legacy mail variables are missing', async () => {
  const app = setup({ env: { EMAIL_FROM: '', EMAIL_TO: '' } });
  assert.equal((await app.submitInquiry(inquiry)).success, true);
  assert.equal(app.calls[0].from, 'NEXBODY <current@example.com>');
  assert.equal(app.calls[0].to, 'current@example.com');
});

test('provider rejection and missing acknowledgement are failures', async () => {
  for (const response of [{ data: null, error: { name: 'validation_error', message: 'Rejected' } }, { data: null, error: null }]) {
    const app = setup({ response });
    assert.equal((await app.submitInquiry(inquiry)).success, false);
    assert.equal(app.calls.length, 1);
  }
});

test('network exception returns a safe form error', async () => {
  const app = setup({ fail: true });
  const result = await app.submitInquiry(inquiry);
  assert.equal(result.success, false);
  assert.ok(!result.error.includes('Network unavailable'));
});

test('legacy mail variables cannot override the CMS contact; reply address and HTML are preserved', async () => {
  const app = setup();
  assert.equal((await app.submitInquiry(inquiry)).success, true);
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0].from, 'NEXBODY <current@example.com>');
  assert.equal(app.calls[0].to, 'current@example.com');
  assert.equal(app.calls[0].replyTo, inquiry.email);
  assert.ok(app.calls[0].html.includes('&lt;script&gt;'));
});

test('invalid customer data never reaches the email provider', async () => {
  const app = setup();
  assert.equal((await app.submitInquiry({ ...inquiry, email: 'invalid' })).success, false);
  assert.equal(app.calls.length, 0);
});

test('inquiry rejects oversized, whitespace-only and header-control input without sending',async()=>{
 for(const invalid of [{fullName:' '.repeat(8)},{company:'  '},{fullName:'Customer\r\nBcc: other@example.com'},{fullName:'x'.repeat(121)},{company:'x'.repeat(201)},{phone:'1'.repeat(41)},{message:'x'.repeat(5001)}]){const app=setup();assert.equal((await app.submitInquiry({...inquiry,...invalid})).success,false);assert.equal(app.calls.length,0);}
 const app=setup();assert.equal((await app.submitInquiry({...inquiry,fullName:'  Test Customer  ',email:' customer@example.com '})).success,true);assert.equal(app.calls[0].replyTo,'customer@example.com');
});


test('inquiry statistics only follows provider acceptance and cannot turn a successful email into failure',async()=>{
 const ok=setup({analyticsFail:true});assert.equal((await ok.submitInquiry(inquiry,'test-event-id')).success,true);assert.deepEqual(ok.analyticsCalls,['test-event-id']);
 const rejected=setup({response:{data:null,error:{name:'provider_rejection'}}});assert.equal((await rejected.submitInquiry(inquiry,'test-event-id')).success,false);assert.equal(rejected.analyticsCalls.length,0);
});
