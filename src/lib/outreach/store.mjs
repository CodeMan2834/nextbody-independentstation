import { createClient } from '@libsql/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {marketHold} from './market-calendar.mjs';

export const stages = ['待审核','待回复','回复待处理','洽谈中','演示','报价','已合作','暂缓','已关闭'];
export const feedback = ['未记录','有兴趣','转介绍','询价','稍后联系','拒绝','退订','硬退信','自动回复'];
export const today = () => new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
export const statement = (sql,...args) => ({sql,args});
const text = n => z.string().trim().min(1).max(n);
const link = z.url().max(2000).refine(s=>new URL(s).protocol==='https:');
const domainName = z.string().trim().toLowerCase().transform(v=>v.replace(/^www\./,'')).pipe(z.string().max(253).regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/));
export const candidate = z.object({
 domain:domainName,company:text(180),country:text(100),business_email:z.email().max(254),
 evidence_url:link,contact_url:link,evidence:text(1800),opening:text(1500),
 priority:z.enum(['A','B','C']).default('B'), segment:text(60).default('dealer'),
 reviewed_on:z.iso.date(),subject:text(220).regex(/^[^\r\n]+$/),body:text(8000)
}).strict();
export const meetingStates=['未安排','邀约中','已确认','已完成','已取消','未出席'];
const meeting=z.object({
 status:z.enum(meetingStates), when:z.union([z.literal(''),z.iso.datetime()]),
 zone:z.string().max(80).refine(v=>{try{new Intl.DateTimeFormat('en',{timeZone:v});return true}catch{return false}}),
 mode:z.enum(['线上','现场']), place:z.string().trim().max(350), outcome:z.string().trim().max(800)
}).refine(m=>m.status!=='已确认'||!!m.when).refine(m=>m.status!=='已完成'||!!m.outcome);
export const change = z.object({
 domain:domainName,version:z.coerce.number().int().positive(),stage:z.enum(stages),feedback:z.enum(feedback),
 owner:z.string().trim().max(100),due:z.union([z.literal(''),z.iso.date()]),action:z.string().trim().max(500),note:z.string().trim().max(4000),meeting:meeting.optional(),contactMethod:z.enum(['','电话','即时通讯','现场沟通']).optional()
}).refine(r=>!r.due||r.action).refine(r=>!r.contactMethod||!!r.note);
export const approvals=z.array(z.object({domain:domainName,version:z.number().int().positive()})).min(1).max(10);
export const freshProgress = {stage:'待审核',feedback:'未记录',owner:'',action:'',due:''};
export function database(){
 const url=process.env.OUTREACH_DATABASE_URL;
 if(!url||url===process.env.TURSO_DATABASE_URL||/nexbody-analytics/i.test(url)) throw Error('请配置独立拓客数据库');
 if(url.startsWith('file:') && process.env.VERCEL) throw Error('云端需要独立拓客数据库');
 if(!url.startsWith('file:') && (!url.startsWith('libsql://')||!process.env.OUTREACH_DATABASE_TOKEN))throw Error('拓客数据库授权不完整');
 return createClient({url,authToken:process.env.OUTREACH_DATABASE_TOKEN});
}
export function insertRow(r,p,mailState,created,{excludePriorContact=false}={}){
 const {subject,body, ...profile}=r;
 const source=excludePriorContact?
 "SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM outreach_mail_links WHERE lower(peer)=?)":
 'VALUES (?,?,?,?,?,?,?,?,?,?,?,?)';
 return statement('INSERT INTO outreach_companies(domain,company,email,profile,progress,subject,body,mail_state,message_id,submitted_at,blocked,created_at) '+source+' ON CONFLICT DO NOTHING',
 r.domain,r.company,r.business_email?.toLowerCase()||null,JSON.stringify(profile),JSON.stringify(p),subject||'',body||'',mailState,r.message_id||null,r.submitted_at||null,Number(r.blocked||0),created,...(excludePriorContact?[r.business_email.toLowerCase()]:[]));
}
const intakeBatch=candidate.array().min(1).max(10);
const dailyTarget=30;

export async function intakeDirectory(db,mode,configured){
 const day=today();
 const [directory,counts,queue]=await db.batch([
   "SELECT domain,company,created_at AS added FROM outreach_companies WHERE json_extract(profile,'$.internal_probe') IS NULL ORDER BY company",
   statement(`SELECT
     count(*) FILTER (WHERE created_at=?) AS added,
     count(*) FILTER (WHERE mail_state='sent' AND date(submitted_at,'+8 hours')=?) AS submitted,
     count(*) FILTER (WHERE mail_state='queued' AND blocked=0) AS queued,
     count(*) FILTER (WHERE mail_state='sending') AS sending,
     count(*) FILTER (WHERE mail_state='uncertain') AS uncertain,
     count(*) FILTER (WHERE blocked=1) AS blocked,
     count(*) FILTER (WHERE json_extract(progress,'$.stage')='暂缓') AS paused,
     count(*) FILTER (WHERE mail_state='sent') AS contacted,
     (SELECT count(*) FROM outreach_received r JOIN outreach_companies c ON c.domain=r.domain
       WHERE r.kind IN ('硬退信','退信通知') AND date(r.at,'+8 hours')=?
       AND json_extract(c.profile,'$.internal_probe') IS NULL) AS returnsToday
     FROM outreach_companies WHERE json_extract(profile,'$.internal_probe') IS NULL`,day,day,day),
   "SELECT json_extract(profile,'$.country') country,count(*) n FROM outreach_companies WHERE mail_state='queued' AND blocked=0 AND json_extract(profile,'$.internal_probe') IS NULL GROUP BY country"
 ],'read');
 const totals=counts.rows[0];
 const deferred=queue.rows.reduce((n,r)=>n+(marketHold(r.country)?r.n:0),0);
 return {
   companies:directory.rows,
   status:{day,mode,deferred,automatic:mode==='live'&&configured,target:dailyTarget,
     remaining:Math.max(0,dailyTarget-totals.added),...totals,checkedAt:new Date().toISOString()}
 };
}

export async function checkIntake(db,data){
 const entries=intakeBatch.parse(data);
 const matches=await db.batch(entries.map(r=>statement(`
   SELECT 1 FROM outreach_companies WHERE domain=? OR company=? OR email=?
   UNION ALL SELECT 1 FROM outreach_mail_links WHERE lower(peer)=? LIMIT 1`,
   r.domain,r.company,r.business_email,r.business_email.toLowerCase())),'read');
 const accepted=new Set();
 const rows=entries.map((r,i)=>{
   const keys=['domain:'+r.domain,'company:'+r.company.replace(/[A-Z]/g,c=>c.toLowerCase()),'email:'+r.business_email.toLowerCase()];
   const duplicate=matches[i].rows.length>0||keys.some(k=>accepted.has(k));
   if(!duplicate)keys.forEach(k=>accepted.add(k));
   return {row:i+1,duplicate,hold:duplicate?null:marketHold(r.country)};
 });
 return {rows,eligible:rows.filter(r=>!r.duplicate).length};
}

export async function registerIntake(db,data,automatic){
 const entries=intakeBatch.parse(data),day=today();
 const writes=entries.map(r=>{
   if(!automatic)return insertRow({...r,added:day},freshProgress,'draft',day,{excludePriorContact:true});
   return insertRow({...r,added:day,automatic_first:true,message_id:'<'+randomUUID()+'@nexbodyfit.com>'},freshProgress,'queued',day,{excludePriorContact:true});
 });
 const results=await db.batch(writes,'write');
 const inserted=results.filter(r=>r.rowsAffected).length;
 return {inserted,queued:automatic?inserted:0,duplicates:entries.length-inserted};
}
export async function snapshot(db){
 const [{rows:records},{rows:logs},{rows:inbox},{rows:sync}] = await db.batch([
 'SELECT * FROM outreach_companies ORDER BY created_at DESC,company','SELECT domain,at,summary FROM outreach_history ORDER BY id DESC',
 'SELECT r.*,l.peer,l.suggested,l.reason FROM outreach_received r LEFT JOIN outreach_mail_links l USING(id) ORDER BY at DESC',"SELECT key,value FROM outreach_sync WHERE key IN ('checked','mail-progress')"],'read');
 const history=new Map();
 for(const e of [...inbox.filter(e=>e.domain).map(e=>({domain:e.domain,at:e.at,summary:e.kind+' · '+e.subject+' '+e.excerpt,kind:e.kind,peer:e.peer,excerpt:e.excerpt})),...logs]){
 if(!history.has(e.domain))history.set(e.domain,[]);history.get(e.domain).push(e);
 }
 const items=records.filter(r=>!JSON.parse(r.profile).internal_probe).map(r=>({...JSON.parse(r.profile),...JSON.parse(r.progress),version:r.revision,subject:r.subject,body:r.body,
 message_id:r.mail_state==='sent'?r.message_id:null,submitted_at:r.submitted_at,smtp:r.mail_state==='sent'?'accepted':null,blocked:r.blocked,mail_state:r.mail_state,log:history.get(r.domain)||[]}));
 for(const item of items){
   item.marketHold=item.mail_state==='queued'&&!item.blocked?marketHold(item.country):null;
   const incoming=item.log.find(e=>['收到回信','历史回信'].includes(e.kind));
   const outgoing=item.log.find(e=>e.kind==='销售已回信');
   const lastTouch=[outgoing?.at,item.lastPersonalAt].filter(Boolean).sort().at(-1);
   const invitation=item.log.find(e=>['收到回信','销售已回信'].includes(e.kind)&&/\b(?:online meeting|meeting link|send me (?:a|an) invit[ae]|schedule a call|set up a call|meet in person|video call|telefonicamente)\b/i.test((e.excerpt||'').split(/Original:|_{4,}/i)[0]));
   item.meetingHint=invitation?{at:invitation.at,excerpt:invitation.excerpt.slice(0,360)}:null;
   item.lastInbound=incoming?.at||null;item.lastOutbound=lastTouch||null;
   item.conversation=incoming&&(!lastTouch||incoming.at>lastTouch)?'待我方回复':lastTouch?'已跟进 · 等客户':item.message_id?'首封已发 · 等客户':'尚未发信';
   if(item.blocked)item.conversation='已停联';
 }
 const visible=new Set(items.map(r=>r.domain));
 const unresolved=inbox.filter(e=>!e.domain&&(!e.suggested||visible.has(e.suggested)));
 return {today:today(),items,stages,feedback,meetingStates,unmatched:unresolved.filter(e=>['收到回信','销售已回信','历史回信'].includes(e.kind)),
 systemMail:inbox.filter(e=>(!e.domain||visible.has(e.domain))&&['退信通知','自动回复','已读回执','工单通知','硬退信'].includes(e.kind)),
 lastSync:sync.find(x=>x.key==='checked')?.value||null,partial:sync.find(x=>x.key==='mail-progress')?.value==='partial'};
}
export const event=(domain,summary)=>statement('INSERT INTO outreach_history(domain,at,summary) VALUES(?,?,?)',domain,new Date().toISOString(),summary);
export async function update(db,data){
 const r=change.parse(data),{domain,version,note,contactMethod,...p}=r;
 if(contactMethod)p.lastPersonalAt=new Date().toISOString();
 const stop=['硬退信','退订','拒绝'].includes(p.feedback);
 const tx=await db.transaction('write');
 try{
 const old=JSON.parse((await tx.execute(statement('SELECT progress FROM outreach_companies WHERE domain=?',domain))).rows[0]?.progress||'{}');
 if(process.env.CRM_TEAM_ENABLED==='true'&&old.owner!==p.owner&&(await tx.execute("SELECT 1 FROM sqlite_master WHERE name='crm_record' AND type='table'")).rows.length){
   const linked=await tx.execute(statement("SELECT 1 FROM crm_record WHERE kind='customers' AND ident=?",domain));
   if(linked.rows.length)throw Error('此客户已纳入 CRM，请在团队空间转交负责人。');
 }
 const res=await tx.execute(statement("UPDATE outreach_companies SET progress=json_patch(progress,?),blocked=MAX(blocked,?),mail_state=CASE WHEN mail_state='queued' AND (coalesce(json_extract(profile,'$.automatic_first'),0)=0 OR ? OR ?<>'待审核') THEN 'draft' ELSE mail_state END,revision=revision+1 WHERE domain=? AND revision=?",JSON.stringify(p),Number(stop),Number(stop),p.stage,domain,version));
 if(!res.rowsAffected)throw Error('记录已更新，请刷新');
 await tx.execute(event(domain,[old.owner!==p.owner?'负责人 '+(old.owner||'待分配')+' → '+(p.owner||'待分配'):'',contactMethod,p.stage,p.feedback,p.action,p.due,JSON.stringify(p.meeting)!==JSON.stringify(old.meeting)&&p.meeting?'会议 '+[p.meeting.status,p.meeting.when,p.meeting.mode,p.meeting.place,p.meeting.outcome].filter(Boolean).join(' · '):'',note].filter(Boolean).join(' · ')));await tx.commit();
 }finally{tx.close()}
}
export async function enqueue(db,selection){
 const tx=await db.transaction('write');
 try{
 for(const r of approvals.parse(selection)){
 const res=await tx.execute(statement("UPDATE outreach_companies SET mail_state='queued',message_id=?,revision=revision+1 WHERE domain=? AND revision=? AND mail_state='draft' AND blocked=0 AND email IS NOT NULL AND body<>'' AND subject<>'' AND json_extract(progress,'$.stage')='待审核' AND coalesce(json_extract(progress,'$.crmPublic'),0)=0",'<'+randomUUID()+'@nexbodyfit.com>',r.domain,r.version));
 if(!res.rowsAffected)throw Error('名单状态已变化，请刷新后重新审核');
 await tx.execute(event(r.domain,'销售已审核首封并加入发信队列'));
 }await tx.commit();
 }finally{tx.close()}
}
