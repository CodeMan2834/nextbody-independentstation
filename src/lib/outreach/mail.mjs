import nodemailer from 'nodemailer';
import {ImapFlow} from 'imapflow';
import {simpleParser} from 'mailparser';
import {createHash} from 'node:crypto';
import {event,statement} from './store.mjs';

const account='Ling@nexbodyfit.com';
export const internalRecipient='825405532@qq.com';
export function mailMode(){return ['internal','live'].includes(process.env.OUTREACH_MAIL_MODE)?process.env.OUTREACH_MAIL_MODE:'off'}
function auth(){if(!process.env.OUTREACH_MAIL_PASSWORD)throw Error('邮箱尚未授权');return {user:account,pass:process.env.OUTREACH_MAIL_PASSWORD}}
export async function drain(db,mode=mailMode(),transport=null){
 if(mode==='off')return 0;
 const smtp=transport||nodemailer.createTransport({host:'smtphz.qiye.163.com',port:Number(process.env.OUTREACH_SMTP_PORT||994),secure:true,name:'nexbodyfit.com',auth:auth(),connectionTimeout:7000,greetingTimeout:7000,socketTimeout:12000});
 const {rows}=await db.execute(statement("SELECT domain FROM outreach_companies WHERE mail_state='queued' AND blocked=0 AND (?='live' OR email=?) ORDER BY created_at LIMIT 10",mode,internalRecipient));
 let count=0;
 for(const {domain} of rows){
 const claim=await db.execute(statement("UPDATE outreach_companies SET mail_state='sending',revision=revision+1 WHERE domain=? AND mail_state='queued' AND blocked=0 AND (?='live' OR email=?) RETURNING email,message_id,subject,body",domain,mode,internalRecipient));
 const r=claim.rows[0];if(!r)continue;
 try{
 const result=await smtp.sendMail({from:{name:'Ling Luo | NEXBODY',address:account},to:r.email,subject:r.subject,text:r.body,messageId:r.message_id,disableUrlAccess:true,disableFileAccess:true});
 if(!result.accepted?.length)throw Error('SMTP 未确认接受');
 const at=new Date().toISOString();
 await db.batch([statement("UPDATE outreach_companies SET mail_state='sent',submitted_at=?,progress=json_set(progress,'$.stage','待回复'),revision=revision+1 WHERE domain=? AND mail_state='sending'",at,domain),event(domain,'网易 SMTP 已接受首封邮件')],'write');count++;
 }catch{
 await db.batch([statement("UPDATE outreach_companies SET mail_state='uncertain',revision=revision+1 WHERE domain=? AND mail_state='sending'",domain),event(domain,'投递结果待核实，请核对邮件记录。系统已停止重试。')],'write');
 }
 }return count;
}
export async function receive(db,parsed,source){
 const refs=[parsed.inReplyTo,...[parsed.references||[]].flat()].filter(Boolean);
 const dsn=parsed.attachments?.find(a=>a.contentType==='message/delivery-status');
 const delivery=dsn?.content.toString('utf8')||'';
 const embedded=parsed.attachments?.filter(a=>['message/rfc822','text/rfc822-headers'].includes(a.contentType)).map(a=>a.content.toString('utf8').match(/^message-id:\s*(<[^>]+>)/im)?.[1]).filter(Boolean)||[];
 const ids=[...new Set([...refs,...embedded])].slice(-30);
 const senders=(parsed.from?.value||[]).map(v=>v.address?.toLowerCase()).filter(Boolean);
 const subject=String(parsed.subject||'').slice(0,300);
 const original= ids.length?(await db.execute({sql:'SELECT * FROM outreach_companies WHERE mail_state IN (\'sent\',\'uncertain\',\'sending\') AND message_id IN ('+ids.map(()=>'?').join(',')+') LIMIT 1',args:ids})).rows[0]:null;
 const recognizable=/\[NX-[a-f\d]+\]|NEXBODY.{0,20}X60|X60 body assessment/i.test(subject);
 if(!original&&!recognizable)return;
 const snippet=String(parsed.text||'').split(/\n\s*>|\nOn .{1,300}wrote:|\nFrom:|\n发件人[:：]/i)[0].trim().slice(0,700);
 const dsnFailed=original && delivery.split(/\r?\n\s*\r?\n/).some(block=>/^Action:\s*failed\s*$/im.test(block)&&/^Status:\s*5\./im.test(block)&&block.match(/^Final-Recipient:\s*[^;]+;\s*([^\s]+)/im)?.[1]?.toLowerCase()===original.email);
 const trustedReply=original&&senders.includes(original.email);
 const kind=dsnFailed?'硬退信':trustedReply&&/^(?:please\s+)?(?:unsubscribe|remove me|stop emailing me|退订)\b[.!\s]*$/im.test(snippet)?'退订':parsed.headers?.get('auto-submitted')&&parsed.headers.get('auto-submitted')!=='no'?'自动回复':'收到回信';
 const domain=trustedReply||dsnFailed?original.domain:null;
 const id=parsed.messageId||createHash('sha256').update(source).digest('hex');
 const tx=await db.transaction('write');try{
 const at=new Date().toISOString();
 const ins=await tx.execute(statement('INSERT INTO outreach_received VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING',id,domain,at,kind,subject,snippet));
 if(ins.rowsAffected&&domain){
 const stop=['退订','硬退信'].includes(kind);
 await tx.execute(statement("UPDATE outreach_companies SET revision=revision+1, blocked=MAX(blocked,?),progress=json_set(progress,'$.stage',CASE WHEN ? THEN '已关闭' ELSE '回复待处理' END,'$.feedback',CASE WHEN ? THEN ? ELSE json_extract(progress,'$.feedback') END) WHERE domain=?",+stop,+stop,+(stop||kind==='自动回复'),kind,domain));
 }await tx.commit();
 }finally{tx.close()}
}
export async function syncInbox(db){
 const client=new ImapFlow({host:'imaphz.qiye.163.com',port:993,secure:true,auth:auth(),logger:false,connectionTimeout:8000,socketTimeout:18000,clientInfo:{name:'NEXBODY CRM',version:'1.0.0'}});
 await client.connect();
 try{
 const box=await client.mailboxOpen('INBOX',{readOnly:true}),key='uid:'+String(box.uidValidity);
 const old=Number((await db.execute(statement('SELECT value FROM outreach_sync WHERE key=?',key))).rows[0]?.value||0);
 const high=Number(box.uidNext)-1;
 if(high>old){
 const uids=await client.search(old?{uid:(old+1)+':'+high}:{since:new Date(Date.now()-30*86400000)},{uid:true});
 for(const uid of (uids||[]).filter(n=>n>old&&n<=high).sort((a,b)=>a-b).slice(0,60)){
 const msg=await client.fetchOne(String(uid),{source:{maxLength:512000}},{uid:true});
 if(msg?.source)await receive(db,await simpleParser(msg.source,{skipHtmlToText:true,skipTextToHtml:true}),msg.source);
 await db.execute(statement('INSERT OR REPLACE INTO outreach_sync VALUES(?,?)',key,String(uid)));
 }
 }await db.execute(statement("INSERT OR REPLACE INTO outreach_sync VALUES('checked',?)",new Date().toISOString()));
 }finally{await client.logout().catch(()=>client.close())}
}
