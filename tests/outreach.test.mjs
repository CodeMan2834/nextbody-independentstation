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
