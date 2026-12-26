import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { NextRequest } from 'next/server.js';
import { COOKIE, ISSUE_PATH, SESSION_SECONDS, issueAuth } from '../src/lib/site-issues/auth.mjs';
import { parseIssue } from '../src/lib/site-issues/issue.mjs';
import { createIssueHandler } from '../src/lib/site-issues/handler.mjs';

const origin = 'https://nexbodyfit.com';
const hash = key => createHash('sha256').update(key).digest('hex');
const key = () => randomBytes(32).toString('base64url');
const dot = 'nb_check_' + key();
const admin = 'nb_notify_' + key();
const env = {
  NODE_ENV: 'production', VERCEL_ENV: 'production', SITE_ISSUES_SESSION_SECRET: key(),
  SITE_ISSUES_DOT_HASH: hash(dot), SITE_ISSUES_OPERATOR_HASH: hash(admin),
};
const body = {
  action: 'check', description: 'Contact   layout overflow', pageUrl: origin + '/contact',
  commits: 'b5cb28e test updates', suggestion: 'Review mobile styles.',
};
function fixture(overrides = {}) {
  const calls = [];
  const handle = createIssueHandler({
    env, open: () => {calls.push('open'); return { close() {calls.push('close');} };},
    check: async () => {calls.push('check'); return {status:'ready', message:'ready'};},
    send: async () => {calls.push('send'); return {status:'accepted', message:'accepted'};},
    ...overrides,
  });
  const request = (payload, opts = {}) => {
    const headers = {'content-type':'application/json', ...opts.headers};
    if (opts.key) headers.authorization = 'Bearer ' + opts.key;
    if (opts.cookie) headers.cookie = opts.cookie;
    if (opts.browser) headers.origin = origin;
    return handle(new NextRequest((opts.origin || origin) + ISSUE_PATH + (opts.query || ''), {
      method: payload ? 'POST' : 'GET', headers,
      body: payload ? JSON.stringify(payload) : undefined,
    }));
  };
  async function login(token) {
    const response = await request({action:'login'}, {key:token,browser:true});
    assert.equal(response.status, 200);
    const cookie = response.headers.get('set-cookie');
    for (const part of ['HttpOnly','Secure','SameSite=Strict','Path='+ISSUE_PATH]) assert.ok(cookie.includes(part));
    assert.ok(!cookie.includes(token));
    return cookie.split(';')[0];
  }
  return {request,calls,login};
}

test('anonymous HTML is login only; foreign credentials, URL credentials and preview deployments cannot access the service', async () => {
  const {request,calls}=fixture();
  const response=await request();
  const html=await response.text();
  assert.match(html,/id="login"/);assert.doesNotMatch(html,/lynn@|id="report"|analytics\.js|meta-pixel/);
  assert.match(response.headers.get('cache-control'),/no-store/);
  assert.match(response.headers.get('cache-control'),/no-transform/);
  assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  for (const options of [{},{cookie:'nexbody-analytics-admin=fake'},{cookie:'nexbody-outreach-intake=fake'},{key:'wrong'}]) {
    assert.equal((await request(body, {browser:true, ...options})).status,401);
  }
  assert.equal((await request(body)).status,403); // No Origin or explicit credential.
  assert.equal((await request(body,{query:'?key=foo',key:dot})).status,403);
  assert.equal((await request(body,{key:dot,origin:'https://example.org'})).status,403);
  assert.equal((await fixture({env:{...env,VERCEL_ENV:'preview'}}).request(body,{key:admin})).status,403);
  assert.equal((await fixture({env:{...env,SITE_ISSUES_SESSION_SECRET:''}}).request(body,{key:admin})).status,401);
  assert.deepEqual(calls,[]);
});

test('Dot can inspect via browser and bearer but cannot send or inherit an operator session', async () => {
  const {request,calls,login}=fixture();
  const cookie=await login(dot);
  const page=await (await request(undefined,{cookie})).text();
  assert.match(page,/Dot · 仅检查/);
  for (const address of ['info@nexbodyfit.com', 'lynn@nexbodyfit.com']) {
    assert.ok(page.includes('<!--email_off-->' + address + '<!--/email_off-->'));
  }
  assert.doesNotMatch(page,/name="(?:to|from|cc|bcc|recipient)"|id="confirm-send"/);
  for (const options of [{key:dot},{browser:true,cookie},{browser:true,key:dot,cookie:await login(admin)}]) {
    const result=await (await request(body,options)).json();
    assert.equal(result.status,'ready');assert.equal(result.canSend,false);assert.ok(!result.confirmation);
    assert.equal((await request({...body,action:'send',confirmation:'anything'},options)).status,403);
  }
  assert.equal(calls.filter(v=>v==='check').length,3);
  assert.ok(!calls.includes('send'));
});

test('operator must check first; confirmation binds fields and active session, authorizing only an explicit send', async () => {
  const {request,calls,login}=fixture();
  const operator={cookie:await login(admin),browser:true};
  const result=await (await request(body,operator)).json();
  assert.equal(result.canSend,true);
  assert.ok(result.confirmation);
  const sending={...body,action:'send',confirmation:result.confirmation};
  for(const patch of [{suggestion:'Different'}, {commits:'abcdef0'}, {description:'new issue'}, {pageUrl:origin+'/about'}, {confirmation:'invalid'}]) {
    assert.equal((await request({...sending,...patch},operator)).status,409);
  }
  assert.equal((await request(sending,{...operator,cookie:await login(admin)})).status,409);
  assert.equal((await request(sending,{cookie:operator.cookie})).status,403);
  assert.equal((await request(sending,{cookie:operator.cookie,headers:{origin:'https://example.org'}})).status,403);
  assert.equal((await request(sending,{key:dot})).status,403);
  assert.deepEqual(calls,['open','check','close']);
  assert.equal((await (await request(sending,operator)).json()).status,'accepted');
  assert.deepEqual(calls.slice(3),['open','send','close']);
  const logout=await request({action:'logout'},operator);
  assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
});

test('check sessions and confirmations expire; rotation invalidates previously issued credentials',()=>{
  const t=Date.now(), auth=issueAuth(env,t);
  const user=auth.bearer('Bearer '+admin);
  const cookie=auth.createSession(user);
  const issue=parseIssue(body).issue;
  const token=auth.confirmation(user,issue);
  assert.ok(auth.session(cookie));assert.equal(auth.session(cookie+'x'),null);
  assert.equal(issueAuth(env,t+SESSION_SECONDS*1000).session(cookie),null);
  assert.equal(issueAuth(env,t+600000).confirmed(user,issue,token),false);
  assert.equal(issueAuth({...env,SITE_ISSUES_OPERATOR_HASH:hash('rotated')}).session(cookie),null);
  assert.equal(issueAuth({...env,SITE_ISSUES_DOT_HASH:hash(admin)}).bearer('Bearer '+admin),null);
  assert.ok(cookie.startsWith('operator.'));assert.equal(COOKIE,'__Secure-nb-site-issues');
});

test('rejects recipient overrides, outside URLs, bad commits and oversized data before touching storage',async()=>{
  const {request,calls}=fixture();
  for(const patch of [
    {to:'person@example.com'},{cc:[]},{bcc:'override'},{from:'spoof'}, {replyTo:'bad'},
    {description:' '},{pageUrl:origin+'.invalid/contact'},{pageUrl:origin+'@example.com/'},
    {pageUrl:origin+'/?token=123'},{pageUrl:origin+'/#id'},{pageUrl:origin+'/%00'},
    {commits:'https://github.com/unrelated/project/commit/123abcd'}, {commits:'abc'},
    {commits:'123abcd\n'.repeat(11)},{suggestion:'x'.repeat(41000)},
  ]) assert.equal((await request({...body,...patch},{key:admin})).status,400);
  assert.equal((await request(body,{key:admin,headers:{'content-type':'text/plain'}})).status,415);
  assert.deepEqual(calls,[]);
});

test('same page and normalized description stay deduplicated across revisions',()=>{
  const a=parseIssue(body).issue;
  const b=parseIssue({...body,commits:'abcdef0',suggestion:'changed',description:' CONTACT layout overflow ',pageUrl:'https://www.nexbodyfit.com/contact/'}).issue;
  assert.equal(a.issueId,b.issueId);
  assert.equal(a.commits,'https://github.com/CodeMan2834/nextbody-independentstation/commit/b5cb28e test updates');
  assert.notEqual(parseIssue({...body,pageUrl:origin+'/about'}).issue.issueId,a.issueId);
  assert.notEqual(parseIssue({...body,description:'New issue'}).issue.issueId,a.issueId);
});

test('a blocked or unavailable check never issues a send capability',async()=>{
  for (const status of ['duplicate','pending','unconfigured','uncertain','limited']) {
    const {request}=fixture({check:async()=>({status,message:'blocked'})});
    const result=await (await request(body,{key:admin})).json();
    assert.equal(result.status,status); assert.ok(!result.confirmation); assert.equal(result.canSend,false);
  }
  const {request}=fixture({open(){throw Error('sensitive connection details');}});
  const response=await request(body,{key:admin});
  assert.equal(response.status,503);assert.doesNotMatch(await response.text(),/sensitive/);
});
