import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {database,insertRow,freshProgress} from '../src/lib/outreach/store.mjs';
const source=process.argv[2];
if(!source)throw Error('请提供原 SQLite 文件路径');
const db=database(),local=new DatabaseSync(source,{readOnly:true});
try{
 await db.executeMultiple(readFileSync(new URL('../db/outreach.sql',import.meta.url),'utf8'));
 const leads=local.prepare(`SELECT l.*,i.day added,t.ref,t.message_id,d.submitted_at,d.status smtp,
 rd.subject,rd.body,w.stage,w.feedback,w.owner,w.action,w.due
 FROM leads l LEFT JOIN touches t USING(domain) LEFT JOIN outreach_delivery d ON d.ref=t.ref
 LEFT JOIN reviewed_drafts rd ON rd.ref=t.ref LEFT JOIN crm_intake i USING(domain) LEFT JOIN crm_work w USING(domain)`).all();
 const tx=await db.transaction('write');let added=0;
 try{
 for(const raw of leads){
 const {stage,feedback,owner,action,due,...r}=raw;
 if(!r.subject&&r.added){
 r.subject='X60 body assessment for '+r.company;
 r.body='Hello '+r.company+' team,\n\n'+r.opening+'\n\nI’m Ling from NEXBODY. Our X60 combines posture, body composition, and neck and shoulder mobility assessments in one report. Would you be the right team to review a short product introduction for your gym projects?\n\nBest regards,\nLing Luo | NEXBODY\nhttps://nexbodyfit.com/products/nexbody-x60\n\nIf you prefer no further emails from me, just reply and I’ll update our list.';
 }
 const p={...freshProgress,stage:stage||(r.message_id?'待回复':r.priority==='C'?'暂缓':'待审核'),feedback:feedback||'未记录',owner:owner||'',action:action||'',due:due||''};
 const written=await tx.execute(insertRow(r,p,r.message_id?'sent':'draft',r.added||r.reviewed_on));if(!written.rowsAffected){
 if(!(await tx.execute({sql:'SELECT domain FROM outreach_companies WHERE domain=?',args:[r.domain]})).rows.length)throw Error('企业邮箱或名称冲突，迁移已回滚');continue}
 added++;
 for(const e of local.prepare('SELECT at,summary FROM crm_log WHERE domain=? ORDER BY id').all(r.domain))await tx.execute({sql:'INSERT INTO outreach_history(domain,at,summary) VALUES(?,?,?)',args:[r.domain,e.at,e.summary]});
 for(const rep of local.prepare('SELECT message_id FROM replies WHERE ref=?').all(r.ref))await tx.execute({sql:'INSERT OR IGNORE INTO outreach_received VALUES(?,?,?,?,?,?)',args:[rep.message_id,r.domain,r.added||r.reviewed_on,'历史回信','','']});
 }await tx.commit();console.log(JSON.stringify({source:leads.length,inserted:added}));
 }finally{tx.close()}
}finally{db.close();local.close()}
