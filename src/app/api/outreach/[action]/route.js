import {scheduledMailAllowed} from '@/lib/outreach/sync-auth.mjs';
import {after,NextResponse} from 'next/server';
import {internalTest} from '@/lib/outreach/internal-test.mjs';
import {timingSafeEqual,createHash} from 'node:crypto';
import {ADMIN_COOKIE,authorised} from '@/lib/analytics/session';
import {adminSettings,localEditingAllowed} from '@/lib/admin-auth';
import {database,statement,candidate,registerIntake,intakeDirectory,checkIntake,snapshot,update,enqueue,event} from '@/lib/outreach/store.mjs';
import {drain,sendBatch,syncInbox,mailMode,internalRecipient} from '@/lib/outreach/mail.mjs';

export const runtime='nodejs';
export const maxDuration=60;
const reply=(body,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex'}});
function matches(token,secret){
 if(!secret||secret.length<32||!token)return false;
 const hash=s=>createHash('sha256').update(s).digest();
 return timingSafeEqual(hash(token),hash(secret));
}
const dotCookie='nexbody-outreach-intake';
const dotToken=r=>(r.headers.get('authorization')||'').replace(/^Bearer /,'')||r.cookies.get(dotCookie)?.value;
const isDot=r=>matches(dotToken(r),process.env.OUTREACH_INTAKE_SECRET);
const isAdmin=r=> localEditingAllowed(r.nextUrl)&&process.env.OUTREACH_DATABASE_URL?.startsWith('file:') ||authorised(r.cookies.get(ADMIN_COOKIE)?.value);
function sameOrigin(r){return r.headers.get('origin')===r.nextUrl.origin && (localEditingAllowed(r.nextUrl)||r.nextUrl.origin===adminSettings().origin)}
export async function GET(req,ctx){
 const {action}=await ctx.params;
 const cron=action==='scheduled';
 if(['mail-sync','send-batch'].includes(action)){
 if(!await scheduledMailAllowed(req.headers.get('authorization')?.replace(/^Bearer /,''),action))return reply({},401);
 if(action==='mail-sync'&&process.env.CRM_TEAM_ENABLED==='true')after(async()=>{
   try{const {reconcile}=await import('@/lib/crm/service.mjs');await reconcile(true)}
   catch{console.warn('CRM reminder reconciliation deferred')}
 });
 let client;try{if(mailMode()==='off')return reply({state:'disabled'});client=database();return reply(action==='send-batch'?await sendBatch(client):await syncInbox(client))}catch{return reply({error:'邮箱同步失败'},503)}finally{client?.close()}
 }
 if(cron?!matches(req.headers.get('authorization')?.replace(/^Bearer /,''),process.env.CRON_SECRET):action==='directory'?!isDot(req):!await isAdmin(req))return reply({error:'请先登录'},401);
 if(!['scheduled','directory','accounts'].includes(action))return reply({},404);
 let db;
 try{
 db=database();
 if(cron){
 if(mailMode()==='off')return reply({state:'disabled'});
 await syncInbox(db);return reply({submitted:await drain(db)});
 }
 if(action==='directory')return reply(await intakeDirectory(db,mailMode(),Boolean(process.env.OUTREACH_MAIL_PASSWORD)));
 return reply({...await snapshot(db),mailMode:mailMode(),internalRecipient});
 }catch{return reply({error:'拓客服务尚未配置或暂时不可用，请核对数据库及邮箱连接。'},503)}finally{db?.close()}
}
export async function POST(req,ctx){
 const {action}=await ctx.params;
 if(action==='internal-test'){
 const token=req.headers.get('authorization')?.replace(/^Bearer /,'');
 if(mailMode()!=='internal'||!token?.match(/^[a-f0-9]{64}$/))return reply({},401);
 let db;try{
 const {operation}=await req.json();db=database();const result=await internalTest(db,token,operation);return result?reply(result):reply({},401);
 }catch{return reply({error:'内部收发测试未完成'},503)}finally{db?.close()}
 }
 const intakeAction=action==='intake'||action==='intake-check';
 const bearer=req.headers.has('authorization')&&intakeAction;
 if(!bearer&&!sameOrigin(req))return reply({},403);
 if(action==='dot-login'){
 if(!matches(req.headers.get('authorization')?.replace(/^Bearer /,''),process.env.OUTREACH_INTAKE_SECRET))return reply({error:'录入授权无效'},401);
 const response=reply({ok:true});response.cookies.set(dotCookie,process.env.OUTREACH_INTAKE_SECRET,{httpOnly:true,secure:true,sameSite:'strict',path:'/api/outreach',maxAge:30*86400});return response;
 }
 if(intakeAction?!isDot(req):!await isAdmin(req))return reply({error:'请先登录'},401);
 if(!intakeAction&&!['follow-up','approve','sync','assign','draft'].includes(action))return reply({},404);
 if(!req.headers.get('content-type')?.startsWith('application/json'))return reply({},415);
 let db;
 try{
 const bytes=await req.text();if(bytes.length>150000)return reply({},413);
 const data=JSON.parse(bytes);db=database();
 if(action==='intake-check')return reply(await checkIntake(db,data));
 if(action==='intake'){
 if(mailMode()==='live'&&!process.env.OUTREACH_MAIL_PASSWORD)return reply({error:'自动发信缺少邮箱配置，请联系管理员。'},503);
 const result=await registerIntake(db,data,mailMode()==='live');
 if(result.queued)after(async()=>{const queue=database();try{await sendBatch(queue)}finally{queue.close()}});
 return reply(result);
 }
 if(action==='follow-up')await update(db,data);
 if(action==='draft'){
 const r=candidate.pick({subject:true,body:true,domain:true}).extend({version: (await import('zod')).z.number().int().positive()}).parse(data);
 const res=await db.execute(statement("UPDATE outreach_companies SET subject=?,body=?,revision=revision+1 WHERE domain=? AND revision=? AND mail_state='draft' AND blocked=0",r.subject,r.body,r.domain,r.version));
 if(!res.rowsAffected)return reply({error:'状态已变化，请刷新'},409);
 }
 if(action==='approve'){
 if(mailMode()==='off'||!process.env.OUTREACH_MAIL_PASSWORD)return reply({error:'发信尚未启用'},409);
 if(mailMode()==='internal'){
 if(!Array.isArray(data)||data.length!==1)return reply({error:'内测模式仅允许内部测试地址'},409);
 const row=await db.execute(statement('SELECT email FROM outreach_companies WHERE domain=?',data[0].domain));
 if(row.rows[0]?.email!==internalRecipient)return reply({error:'内测模式仅允许内部测试地址'},409);
 }
 await enqueue(db,data);
 after(async()=>{const queue=database();try{await drain(queue)}finally{queue.close()}});
 }
 if(action==='sync'){if(mailMode()==='off')return reply({error:'邮箱同步尚未启用'},409);return reply(await syncInbox(db))}
 if(action==='assign'){
 const tx=await db.transaction('write');try{
 const match=(await tx.execute(statement('SELECT r.kind,l.peer,l.suggested FROM outreach_received r LEFT JOIN outreach_mail_links l USING(id) WHERE r.id=? AND r.domain IS NULL',data.id))).rows[0];
 if(!match||!['收到回信','销售已回信','历史回信'].includes(match.kind))return reply({error:'邮件已认领或不可关联'},409);
 const r=await tx.execute(statement("UPDATE outreach_received SET domain=? WHERE id=? AND domain IS NULL",data.domain,data.id));
 if(!r.rowsAffected)return reply({error:'回信已分配或不存在'},409);
 if(match.peer&&match.suggested===data.domain)await tx.execute(statement("UPDATE outreach_received SET domain=? WHERE domain IS NULL AND kind IN ('收到回信','销售已回信') AND id IN (SELECT id FROM outreach_mail_links WHERE peer=? AND suggested=?)",data.domain,match.peer,data.domain));
 await tx.execute(statement("UPDATE outreach_companies SET revision=revision+1 WHERE domain=?",data.domain));
 await tx.execute(event(data.domain,'销售手动认领来信'));await tx.commit();
 }finally{tx.close()}
 }
 return reply({ok:true});
 }catch(e){
 if(e?.name==='ZodError'||e instanceof SyntaxError)return reply({error:'字段不完整或格式无效'},400);
 if(['记录已更新，请刷新','名单状态已变化，请刷新后重新审核','此客户已纳入 CRM，请在团队空间转交负责人。'].includes(e.message))return reply({error:e.message},409);
 return reply({error:'操作未完成，请刷新状态并核对服务配置。'},503);
 }finally{db?.close()}
}
