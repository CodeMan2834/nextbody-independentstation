import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createClient} from '@libsql/client';
import {simpleParser} from 'mailparser';
import {candidate,enqueue,freshProgress,insertRow,snapshot,update} from '../src/lib/outreach/store.mjs';
import {drain,receive} from '../src/lib/outreach/mail.mjs';

test('intake, exact draft approval, restricted delivery and reply attribution',async t=>{
 const db=createClient({url:'file::memory:?cache=shared'});
 t.after(()=>db.close());
 await db.executeMultiple(readFileSync(new URL('../db/outreach.sql',import.meta.url),'utf8'));
 const r=candidate.parse({company:'QA Demo',country:'Oman',domain:'qa.example',business_email:'buyer@qa.example',evidence_url:'https://qa.example/',contact_url:'https://qa.example/contact',evidence:'Demo test',opening:'Dear team',reviewed_on:'2026-12-09',subject:'NEXBODY X60 demo',body:'An internal test.'});
 const add=()=>db.execute(insertRow(r,freshProgress,'draft','2026-12-09'));
 assert.equal((await add()).rowsAffected,1);assert.equal((await add()).rowsAffected,0);
 const approve=()=>enqueue(db,[{domain:r.domain,version:1}]);
 await approve();await assert.rejects(approve);
 let submitted=0;const smtp={async sendMail(m){submitted++;assert.equal(m.text,r.body);return {accepted:[r.business_email]}}};
 assert.equal(await drain(db,'internal',smtp),0);
 assert.equal(await drain(db,'live',smtp),1);assert.equal(await drain(db,'live',smtp),0);assert.equal(submitted,1);
 let item=(await snapshot(db)).items[0];assert.equal(item.stage,'待回复');
 const raw=Buffer.from('From: buyer@qa.example\r\nTo: Ling@nexbodyfit.com\r\nSubject: Re: NEXBODY X60 demo\r\nIn-Reply-To: '+item.message_id+'\r\nMessage-ID: <response@qa.example>\r\n\r\nPlease unsubscribe.');
 await receive(db,await simpleParser(raw),raw);await receive(db,await simpleParser(raw),raw);
 item=(await snapshot(db)).items[0];assert.equal(item.blocked,1);assert.equal(item.feedback,'退订');
 assert.equal((await db.execute('SELECT COUNT(*) n FROM outreach_received')).rows[0].n,1);
 await assert.rejects(update(db,{domain:r.domain,version:1,...freshProgress,note:''}));
 const spoof=Buffer.from('From: other@other.example\r\nSubject: Re: NEXBODY X60 demo\r\nIn-Reply-To: '+item.message_id+'\r\nMessage-ID: <two@other.example>\r\n\r\nHi');
 await receive(db,await simpleParser(spoof),spoof);assert.equal((await snapshot(db)).unmatched.length,1);
});

test('two-way correspondence, system notices, handoffs and meeting history',async t=>{
 const db=createClient({url:'file::memory:?cache=shared'});t.after(()=>db.close());
 await db.executeMultiple(readFileSync(new URL('../db/outreach.sql',import.meta.url),'utf8'));
 await db.executeMultiple('DELETE FROM outreach_mail_links; DELETE FROM outreach_received; DELETE FROM outreach_history; DELETE FROM outreach_companies;');
 const r={domain:'buyer.example',company:'Buyer',business_email:'office@buyer.example',message_id:'<original@nx>',subject:'Distribution plans for next year',body:'Introduction'};
 await db.execute(insertRow(r,{...freshProgress,stage:'报价'},'sent','2026-12-01'));
 const send=async ({id,from,to='Ling@nexbodyfit.com',minute,subject='Re: '+r.subject,refs=r.message_id,body='Can we arrange a call?',folder='in',headers=''})=>{
 const raw=Buffer.from(['Message-ID: <'+id+'@test>','From: '+from,'To: '+to,'Subject: '+subject,'In-Reply-To: '+refs,headers,'',body].filter((line,index)=>index!==5||line).join('\r\n'));
 await receive(db,await simpleParser(raw),raw,folder,new Date(Date.UTC(2026,11,10,2,minute)));
 };
 const alternate='kate@buyer.example',ling='Ling@nexbodyfit.com';
 await send({id:'ask',from:alternate,minute:1});
 assert.equal((await snapshot(db)).unmatched[0].suggested,r.domain);
 await send({id:'answer',from:ling,to:alternate,refs:'<ask@test>',minute:3,folder:'out'});
 let s=await snapshot(db),item=s.items[0];assert.equal(s.unmatched.length,0);assert.equal(item.conversation,'已跟进 · 等客户');
 const next={id:'again',from:alternate,minute:4};await send(next);await send(next);
 await send({id:'forward',from:ling,to:'sales@nexbodyfit.com',minute:5,folder:'out'});
 await send({id:'ticket',from:'desk@external.example',subject:'[##12345##] Your ticket has been Closed',body:'Your ticket "'+r.subject+'" has been Closed',minute:6,headers:'Auto-Submitted: auto-generated'});
 s=await snapshot(db);item=s.items[0];assert.equal(item.conversation,'待我方回复');assert.equal(item.stage,'报价');assert.equal(s.systemMail[0].kind,'工单通知');
 assert.equal(item.log.filter(e=>e.kind==='收到回信').length,2);
 const meeting={status:'已确认',mode:'现场',when:'2026-12-20T07:00:00.000Z',place:'Hall A',zone:'Asia/Dubai',outcome:''};
 const change={...freshProgress,domain:r.domain,version:item.version,stage:'洽谈中',owner:'Ling',action:'准备演示',due:'2026-12-19',meeting,note:''};
 await update(db,change);item=(await snapshot(db)).items[0];assert.deepEqual(item.meeting,meeting);
 assert.equal(item.conversation,'待我方回复');await assert.rejects(update(db,change));
 await assert.rejects(update(db,{...change,version:item.version,meeting:{...meeting,when:''}}));
 await update(db,{...change,version:item.version,contactMethod:'电话',note:'已与客户确认议程',meeting:{...meeting,status:'已完成',outcome:'安排报价'}});
 item=(await snapshot(db)).items[0];assert.equal(item.conversation,'已跟进 · 等客户');assert.equal(item.meeting.outcome,'安排报价');
});
