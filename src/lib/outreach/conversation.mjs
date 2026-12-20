import {createHash} from 'node:crypto';
import {statement} from './store.mjs';

const outbound='销售已回信', human='收到回信', internal='内部转交';
export const systemKinds=['自动回复','工单通知','退信通知','硬退信','已读回执'];
const addresses=field=>(field?.value||[]).map(v=>v.address?.toLowerCase()).filter(Boolean);
const isTeam=address=>address.endsWith('@nexbodyfit.com');
const one=values=>{const found=[...new Set(values.filter(Boolean))];return found.length===1?found[0]:null};
const subjectKey=s=>s.replace(/^(?:(?:re|fw|fwd|回复|转发)\s*[:：]\s*)+/gi,'').trim().toLowerCase();
export async function mailIndex(db){
 const [companies,messages]=await db.batch([
 "SELECT domain,email,message_id,subject FROM outreach_companies WHERE mail_state IN ('sent','uncertain','sending')",
 'SELECT r.id,r.domain,r.kind,l.peer,l.ticket,l.suggested FROM outreach_received r LEFT JOIN outreach_mail_links l USING(id)'
 ],'read');
 const customers=companies.rows,threads=new Map(),contacts=new Map(),tickets=new Map();
 for(const c of customers){if(c.email)contacts.set(c.email.toLowerCase(),c.domain);if(c.message_id)threads.set(c.message_id,c.domain)}
 const index={customers,threads,contacts,tickets,pending:new Map(),unconfirmed:new Map()};
 if(process.env.CRM_TEAM_ENABLED==='true'&&(await db.execute("SELECT 1 FROM sqlite_master WHERE name='crm_record' AND type='table'")).rows.length){
   const approved=await db.execute("SELECT DISTINCT a.value AS email FROM crm_record c,json_each(c.payload,'$.approvedEmails') a WHERE c.kind='customers' AND json_extract(c.payload,'$.status')!='已停联'");
   index.crmPeers=new Set(approved.rows.map(r=>r.email));
 }
 for(const m of messages.rows)remember(index,m);
 return index;
}
function remember(index,m){
 if(!m.domain){if(m.suggested){index.pending.set(m.id,m.suggested);if(m.kind===human)index.unconfirmed.set(m.id,{peer:m.peer,domain:m.suggested})}return}
 index.threads.set(m.id,m.domain);
 if(m.peer && [human,outbound].includes(m.kind))index.contacts.set(m.peer,m.domain);
 if(m.ticket&&m.peer)index.tickets.set(m.peer+'|'+m.ticket,m.domain);
}
export async function receive(db,parsed,source,folder='in',internalDate=null,index=null){
 index||=await mailIndex(db);
 const sender=addresses(parsed.from)[0]||'',to=[...addresses(parsed.to),...addresses(parsed.cc)];
 const sent=folder==='out';
 if(sent&&sender!=='ling@nexbodyfit.com')return;
 const subject=String(parsed.subject||'').slice(0,300);
 // Internal CRM login codes and calendar notifications never belong in customer timelines.
 if(isTeam(sender)&&/^NEXBODY CRM\s*·/.test(subject))return;
 const body=String(parsed.text||'');
 const excerpt=body.split(/\n\s*>|\nOn .{1,300}wrote:|\nFrom:|\n发件人[:：]/i)[0].trim().slice(0,700);
 const id=parsed.messageId||createHash('sha256').update(source).digest('hex');
 if(index.customers.some(c=>c.message_id===id))return;
 const refs=[parsed.inReplyTo,...[parsed.references||[]].flat()].flatMap(h=>String(h||'').match(/<[^>]+>/g)||[]);
 const embedded=(parsed.attachments||[]).filter(a=>['message/rfc822','text/rfc822-headers'].includes(a.contentType)).map(a=>a.content.toString('utf8').match(/^message-id:\s*(<[^>]+>)/im)?.[1]);
 const thread=one([...refs,...embedded].map(ref=>index.threads.get(ref)));
 const pendingThread=one(refs.map(ref=>index.pending.get(ref)));
 const external=to.filter(a=>!isTeam(a)),peer=sent?external[0]||to[0]||'':sender;
 const exact=sent?one(external.map(a=>index.contacts.get(a))):index.contacts.get(sender);
 const mailDomain=peer.split('@')[1];
 const company=index.customers.find(c=>c.domain===mailDomain);
 const title=subjectKey(subject);
 const bySubject=one(index.customers.filter(c=>c.subject&&subjectKey(c.subject)===title).map(c=>c.domain));
 const receipt=/^(?:【邮件已读提醒】|read receipt:|已读[:：])/i.test(subject);
 const auto=receipt||String(parsed.headers?.get('auto-submitted')||'no').toLowerCase()!=='no';
 const ticket=(!sent && /\bticket\b/i.test(subject+' '+excerpt))?(subject+' '+excerpt).match(/(?:ticket(?:\s+ID)?\s*[#:"']*\s*|#)(\d{4,})/i)?.[1]||'':'';
 const notice=ticket && /ticket.{0,220}(?:created|closed)|(?:created|closed).{0,100}ticket/is.test(subject+' '+excerpt);
 const dsn=parsed.attachments?.find(a=>a.contentType==='message/delivery-status')?.content.toString('utf8')||'';
 const bounce=!sent&&(!!dsn||(/mailer-daemon|postmaster|mail[_-]?return|systemmessage/i.test(sender)&&/退信|returned|undeliver|failure/i.test(subject))||/^系统退信\/The email is returned$/i.test(subject));
 const isSystem=!sent&&(bounce||notice||auto);
 const quoted=isSystem||sent&&!external.length?one(index.customers.filter(c=>c.subject?.length>12&&(body.toLowerCase().replace(/\s+/g,' ').includes(c.subject.toLowerCase())||title.includes(c.subject.toLowerCase()))).map(c=>c.domain)):null;
 const bounced=bounce?one(index.customers.filter(c=>c.email&&(dsn+' '+body).toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g)?.includes(c.email.toLowerCase())).map(c=>c.domain)):null;
 const ticketDomain=ticket&&index.tickets.get(peer+'|'+ticket);
 let domain=exact||null,suggested=null,reason='';
 let kind=sent?(external.length?outbound:internal):human;
 if(isSystem){
   domain=thread||bounced||ticketDomain||quoted||exact||company?.domain||bySubject||null;
   const hard=domain&&index.customers.find(c=>c.domain===domain);
   const failed=hard&&dsn.split(/\r?\n\s*\r?\n/).some(b=>/^Action:\s*failed\s*$/im.test(b)&&/^Status:\s*5\./im.test(b)&&b.match(/^Final-Recipient:\s*[^;]+;\s*([^\s]+)/im)?.[1]?.toLowerCase()===hard.email);
   kind=bounce?(failed?'硬退信':'退信通知'):notice?'工单通知':receipt?'已读回执':'自动回复';
 }else if(sent){
   if(external.length){if(!external.every(a=>index.contacts.get(a)===exact))domain=null;
      if(!domain&&external.length===1&&thread&&(company?.domain===thread||index.contacts.get(peer)===thread))domain=thread;
      if(!domain){suggested=thread||pendingThread||company?.domain||bySubject;reason=external.length===1?'单一外发收件人':'核对外发收件人'} }
   else domain=thread||bySubject||quoted;
 }else if(!domain){
   suggested=thread||pendingThread||company?.domain||bySubject;reason=thread||pendingThread?'同一邮件线程，发件地址有变化':company?'公司域名一致，需确认联系人':'相同邮件主题';
 }
 const replied=sent&&external.length===1&&refs.map(id=>index.unconfirmed.get(id)).find(m=>m?.peer===peer&&m.domain===suggested);
 if(replied){domain=replied.domain;suggested=null;reason='销售已在原线程回复同一联系人'}
 if(exact&&thread&&exact!==thread){domain=null;suggested=thread;reason='联系人与邮件线程指向不同企业'}
 const trackedPeer=!isSystem&&(!sent||external.length===1)&&index.crmPeers?.has(peer);
 if(!domain&&!suggested&&!trackedPeer&&!/\[NX-[a-f\d]+\]|NEXBODY.{0,20}X60|X60 body assessment/i.test(subject)&&!index.threads.has(id))return;
 if(!sent&&!isSystem&&exact&&domain===exact&&/^(?:please\s+)?(?:unsubscribe|remove me|stop emailing me|退订)[.!\s]*$/im.test(excerpt))kind='退订';
 const when=new Date(internalDate||parsed.date||Date.now());
 const at=(Number.isFinite(+when)?when:new Date()).toISOString();
 const writes=[
 statement('INSERT INTO outreach_received VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET domain=COALESCE(outreach_received.domain,excluded.domain),at=excluded.at,kind=excluded.kind,subject=excluded.subject,excerpt=excluded.excerpt',id,domain,at,kind,subject,excerpt),
 statement('INSERT INTO outreach_mail_links VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET peer=excluded.peer,suggested=excluded.suggested,reason=excluded.reason,ticket=excluded.ticket',id,peer,suggested||null,reason,ticket)];
 if(replied)writes.push(statement("UPDATE outreach_received SET domain=? WHERE domain IS NULL AND kind IN ('收到回信','销售已回信') AND id IN (SELECT id FROM outreach_mail_links WHERE peer=? AND suggested=?)",domain,peer,domain));
 if(domain&&['硬退信','退订'].includes(kind))writes.push(statement("UPDATE outreach_companies SET blocked=1,revision=revision+1,progress=json_set(progress,'$.stage','已关闭','$.feedback',?) WHERE domain=? AND blocked=0",kind,domain));
 await db.batch(writes,'write');remember(index,{id,domain,kind,peer,ticket,suggested});
}
