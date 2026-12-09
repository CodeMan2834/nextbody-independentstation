import {createHash} from 'node:crypto';
import {freshProgress,insertRow,statement,today,enqueue} from './store.mjs';
import {drain,internalRecipient,mailMode,syncInbox} from './mail.mjs';

export async function internalTest(db,token,operation){
 if(mailMode()!=='internal'||!token?.match(/^[a-f0-9]{64}$/)||!['sync','send'].includes(operation))return null;
 const key='internal-test:'+createHash('sha256').update(token).digest('hex');
 const used=await db.execute(statement('DELETE FROM outreach_sync WHERE key=? AND CAST(value AS INTEGER)>?',key,Date.now()));
 if(!used.rowsAffected)return null;
 const domain='internal-test.nexbodyfit.com';
 if(operation==='send'){
 const r={domain,company:'NEXBODY 内部收发验证',country:'内部',segment:'qa',priority:'C',internal_probe:true,business_email:internalRecipient,added:today(),subject:'NEXBODY X60 · 云端收发验证',body:'这是 Ling 邮箱发出的内部测试邮件，用于验证 NEXBODY 客户看板的发信及回信归档。请在这封信上直接点击回复，并写「云端验证收到」。谢谢。'};
 await db.execute(insertRow(r,freshProgress,'draft',today()));
 const row=(await db.execute(statement('SELECT mail_state,revision FROM outreach_companies WHERE domain=?',domain))).rows[0];
 if(row.mail_state==='draft')await enqueue(db,[{domain,version:row.revision}]);
 await drain(db,'internal');
 }
 let inbox='checked';try{await syncInbox(db)}catch{inbox='unavailable'}
 const {rows}=await db.execute(statement('SELECT mail_state,submitted_at,(SELECT count(*) FROM outreach_received WHERE domain=?) replies FROM outreach_companies WHERE domain=?',domain,domain));
 return {inbox,internal:rows[0]||null};
}
