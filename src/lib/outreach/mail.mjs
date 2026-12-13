import nodemailer from 'nodemailer';
import {ImapFlow} from 'imapflow';
import {simpleParser} from 'mailparser';
import {mailIndex,receive} from './conversation.mjs';
export {receive} from './conversation.mjs';
import {event,statement} from './store.mjs';
import {marketHold} from './market-calendar.mjs';

const account='Ling@nexbodyfit.com';
export const internalRecipient='825405532@qq.com';
export function mailMode(){return ['internal','live'].includes(process.env.OUTREACH_MAIL_MODE)?process.env.OUTREACH_MAIL_MODE:'off'}
function auth(){if(!process.env.OUTREACH_MAIL_PASSWORD)throw Error('邮箱尚未授权');return {user:account,pass:process.env.OUTREACH_MAIL_PASSWORD}}
export async function drain(db,mode=mailMode(),transport=null){
 return (await sendBatch(db,mode,transport)).submitted;
}
export async function sendBatch(db,mode=mailMode(),transport=null){
 if(mode==='off')return {submitted:0,remaining:0};
 const now=Date.now(),lease=String(now+120000);
 const lock=await db.execute(statement("INSERT INTO outreach_sync VALUES('send-lock',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(value AS INTEGER)<?",lease,now));
 if(!lock.rowsAffected)return {busy:true,submitted:0};
 try{
 await db.execute(statement("UPDATE outreach_companies SET mail_state='uncertain',revision=revision+1 WHERE mail_state='sending' AND json_extract(progress,'$.claimedAt')<?",now-120000));
 const eligible="mail_state='queued' AND blocked=0 AND COALESCE(json_extract(progress,'$.retryAt'),0)<=? AND (?='live' OR email=?)";
 const fields="email,json_extract(profile,'$.country') country,json_extract(profile,'$.internal_probe') probe";
 const open=(r,time)=>(mode==='internal'&&r.probe===1&&r.email===internalRecipient)||!marketHold(r.country,time);
 // Filter before taking ten. The cron loop must stop when only deferred mail remains.
 async function readyQueue(){
   const at=Date.now();
   const {rows}=await db.execute(statement('SELECT domain,'+fields+' FROM outreach_companies WHERE '+eligible+' ORDER BY created_at,rowid',at,mode,internalRecipient));
   return rows.filter(r=>open(r,at));
 }
 const rows=await readyQueue();
 if(!rows.length)return {submitted:0,remaining:0};
 const smtp=transport||nodemailer.createTransport({host:'smtphz.qiye.163.com',port:Number(process.env.OUTREACH_SMTP_PORT||994),secure:true,name:'nexbodyfit.com',auth:auth(),connectionTimeout:7000,greetingTimeout:7000,socketTimeout:12000});
 let count=0;
 for(const {domain} of rows.slice(0,10)){
 if(Date.now()-now>30000)break;
 const claim=await db.execute(statement("UPDATE outreach_companies SET mail_state='sending',progress=json_set(progress,'$.claimedAt',?,'$.attempt',coalesce(json_extract(progress,'$.attempt'),0)+1),revision=revision+1 WHERE domain=? AND "+eligible+" RETURNING "+fields+",message_id,subject,body,json_extract(progress,'$.attempt') attempt",Date.now(),domain,Date.now(),mode,internalRecipient));
 const r=claim.rows[0];if(!r)continue;
 if(!open(r,Date.now())){
   await db.execute(statement("UPDATE outreach_companies SET mail_state='queued',progress=json_remove(json_set(progress,'$.attempt',?), '$.claimedAt'),revision=revision+1 WHERE domain=? AND mail_state='sending'",r.attempt-1,domain));
   continue;
 }
 try{
 const result=await smtp.sendMail({from:{name:'Ling Luo | NEXBODY',address:account},to:r.email,subject:r.subject,text:r.body,messageId:r.message_id,disableUrlAccess:true,disableFileAccess:true});
 if(!result.accepted?.length)throw Error('SMTP 未确认接受');
 const at=new Date().toISOString();
 await db.batch([statement("UPDATE outreach_companies SET mail_state='sent',submitted_at=?,progress=json_set(progress,'$.stage','待回复'),revision=revision+1 WHERE domain=? AND mail_state='sending'",at,domain),event(domain,'网易 SMTP 已接受首封邮件')],'write');count++;
 }catch(e){
 // A temporary rejection or failure before submission can be retried without duplicating delivery.
 const retryable=(e.responseCode>=400&&e.responseCode<500)||['EDNS','ECONNECTION'].includes(e.code)&&e.command==='CONN';
 if(retryable&&r.attempt<4){
 await db.batch([statement("UPDATE outreach_companies SET mail_state='queued',progress=json_set(progress,'$.retryAt',?),revision=revision+1 WHERE domain=? AND mail_state='sending'",Date.now()+15*60000*r.attempt,domain),event(domain,'网易暂未接受投递，稍后自动重试')],'write');
 continue;
 }
 await db.batch([statement("UPDATE outreach_companies SET mail_state='uncertain',revision=revision+1 WHERE domain=? AND mail_state='sending'",domain),event(domain,'投递结果待核实，请核对邮件记录。系统已停止重试。')],'write');
 }
 }
 return {submitted:count,remaining:(await readyQueue()).length};
 }finally{await db.execute(statement("DELETE FROM outreach_sync WHERE key='send-lock' AND value=?",lease))}
}
async function syncFolder(client,db,path,direction,index,deadline){
 const box=await client.mailboxOpen(path,{readOnly:true});
 const key='conversation-v1:'+direction+':'+String(box.uidValidity);
 const saved=(await db.execute(statement('SELECT value FROM outreach_sync WHERE key=?',key))).rows[0];
 const old=Number(saved?.value||0), high=Number(box.uidNext)-1;
 if(high<=old)return true;
 const found=await client.search(saved?{uid:(old+1)+':'+high}:{since:new Date(Date.now()-30*86400000)},{uid:true});
 if(!Array.isArray(found))throw Error('邮箱未返回搜索结果');
 const ids=found.filter(n=>n>old&&n<=high).sort((a,b)=>a-b);
 let cursor=old;
 for(let i=0;i<ids.length&&Date.now()<deadline;i+=12){
   const chunk=ids.slice(i,i+12);
   const fetched=await client.fetchAll(chunk.join(','),{source:{maxLength:384000},internalDate:true},{uid:true});
   for(const msg of fetched.sort((a,b)=>a.uid-b.uid)){
     if(!msg.source)throw Error('邮件暂时不可读');
     await receive(db,await simpleParser(msg.source,{skipTextToHtml:true}),msg.source,direction,msg.internalDate,index);
   }
   cursor=chunk.at(-1);
   await checkpoint(db,key,cursor);
 }
 if(!ids.length||cursor===ids.at(-1)){await checkpoint(db,key,high);return true}
 return false;
}
function checkpoint(db,key,uid){
 return db.execute(statement('INSERT INTO outreach_sync VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(value AS INTEGER)<CAST(excluded.value AS INTEGER)',key,String(uid)));
}
export async function syncInbox(db){
 const lease=String(Date.now()+120000);
 const lock=await db.execute(statement("INSERT INTO outreach_sync VALUES('mail-lock',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(value AS INTEGER)<?",lease,Date.now()));
 if(!lock.rowsAffected)return {busy:true};
 let client;
 try{
 client=new ImapFlow({host:'imaphz.qiye.163.com',port:993,secure:true,auth:auth(),logger:false,connectionTimeout:8000,socketTimeout:14000,clientInfo:{name:'NEXBODY CRM',version:'2.0'}});
 const start=Date.now();
 await client.connect();
 const sent=(await client.list()).find(f=>f.specialUse==='\\Sent'||/^(已发送|sent(?: items| mail)?)$/i.test(f.path));
 if(!sent)throw Error('未找到已发送文件夹');
 const idx=await mailIndex(db);
 const inboxDone=await syncFolder(client,db,'INBOX','in',idx,start+20000);
 const sentDone=await syncFolder(client,db,sent.path,'out',idx,start+40500);
 const partial=!inboxDone||!sentDone;
 const status=[statement("INSERT OR REPLACE INTO outreach_sync VALUES('mail-progress',?)",partial?'partial':'ok')];
 if(!partial)status.push(statement("INSERT OR REPLACE INTO outreach_sync VALUES('checked',?)",new Date().toISOString()));
 await db.batch(status,'write');return {partial};
 }finally{try{if(client?.usable)await client.logout();else client?.close()}finally{await db.execute(statement("DELETE FROM outreach_sync WHERE key='mail-lock' AND value=?",lease))}}
}
