import { createClient } from '@libsql/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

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
export const change = z.object({
 domain:domainName,version:z.coerce.number().int().positive(),stage:z.enum(stages),feedback:z.enum(feedback),
 owner:z.string().trim().max(100),due:z.union([z.literal(''),z.iso.date()]),action:z.string().trim().max(500),note:z.string().trim().max(4000)
}).refine(r=>!r.due||r.action);
export const approvals=z.array(z.object({domain:domainName,version:z.number().int().positive()})).min(1).max(10);
export const freshProgress = {stage:'待审核',feedback:'未记录',owner:'',action:'',due:''};
export function database(){
 const url=process.env.OUTREACH_DATABASE_URL;
 if(!url||url===process.env.TURSO_DATABASE_URL||/nexbody-analytics/i.test(url)) throw Error('请配置独立拓客数据库');
 if(url.startsWith('file:') && process.env.VERCEL) throw Error('云端需要独立拓客数据库');
 if(!url.startsWith('file:') && (!url.startsWith('libsql://')||!process.env.OUTREACH_DATABASE_TOKEN))throw Error('拓客数据库授权不完整');
 return createClient({url,authToken:process.env.OUTREACH_DATABASE_TOKEN});
}
export function insertRow(r,p,mailState,created){
 const {subject,body, ...profile}=r;
 return statement('INSERT INTO outreach_companies(domain,company,email,profile,progress,subject,body,mail_state,message_id,submitted_at,blocked,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING',
 r.domain,r.company,r.business_email?.toLowerCase()||null,JSON.stringify(profile),JSON.stringify(p),subject||'',body||'',mailState,r.message_id||null,r.submitted_at||null,Number(r.blocked||0),created);
}
export async function snapshot(db){
 const [{rows:records},{rows:logs},{rows:inbox},{rows:sync}] = await db.batch([
 'SELECT * FROM outreach_companies ORDER BY created_at DESC,company','SELECT domain,at,summary FROM outreach_history ORDER BY id DESC',
 'SELECT * FROM outreach_received ORDER BY at DESC','SELECT value FROM outreach_sync WHERE key=\'checked\''],'read');
 const history=new Map();
 for(const e of [...inbox.filter(e=>e.domain).map(e=>({domain:e.domain,at:e.at,summary:e.kind+' · '+e.subject+' '+e.excerpt})),...logs]){
 if(!history.has(e.domain))history.set(e.domain,[]);history.get(e.domain).push(e);
 }
 const items=records.filter(r=>!JSON.parse(r.profile).internal_probe).map(r=>({...JSON.parse(r.profile),...JSON.parse(r.progress),version:r.revision,subject:r.subject,body:r.body,
 message_id:r.mail_state==='sent'?r.message_id:null,submitted_at:r.submitted_at,smtp:r.mail_state==='sent'?'accepted':null,blocked:r.blocked,mail_state:r.mail_state,log:history.get(r.domain)||[]}));
 return {today:today(),items,stages,feedback,unmatched:inbox.filter(e=>!e.domain),lastSync:sync[0]?.value||null};
}
export const event=(domain,summary)=>statement('INSERT INTO outreach_history(domain,at,summary) VALUES(?,?,?)',domain,new Date().toISOString(),summary);
export async function update(db,data){
 const r=change.parse(data),{domain,version,note,...p}=r;
 const stop=['硬退信','退订','拒绝'].includes(p.feedback);
 const tx=await db.transaction('write');
 try{
 const res=await tx.execute(statement("UPDATE outreach_companies SET progress=?,blocked=MAX(blocked,?),mail_state=CASE WHEN mail_state='queued' THEN 'draft' ELSE mail_state END,revision=revision+1 WHERE domain=? AND revision=?",JSON.stringify(p),Number(stop),domain,version));
 if(!res.rowsAffected)throw Error('记录已更新，请刷新');
 await tx.execute(event(domain,[p.stage,p.feedback,p.action,note].filter(Boolean).join(' · ')));await tx.commit();
 }finally{tx.close()}
}
export async function enqueue(db,selection){
 const tx=await db.transaction('write');
 try{
 for(const r of approvals.parse(selection)){
 const res=await tx.execute(statement("UPDATE outreach_companies SET mail_state='queued',message_id=?,revision=revision+1 WHERE domain=? AND revision=? AND mail_state='draft' AND blocked=0 AND email IS NOT NULL AND body<>'' AND subject<>'' AND json_extract(progress,'$.stage')='待审核'",'<'+randomUUID()+'@nexbodyfit.com>',r.domain,r.version));
 if(!res.rowsAffected)throw Error('名单状态已变化，请刷新后重新审核');
 await tx.execute(event(r.domain,'销售已审核首封并加入发信队列'));
 }await tx.commit();
 }finally{tx.close()}
}
