import {createRemoteJWKSet,jwtVerify} from 'jose';
const issuer='https://token.actions.githubusercontent.com';
const keys=createRemoteJWKSet(new URL(issuer+'/.well-known/jwks'));
const workflow='codeman2834/nextbody-independentstation/.github/workflows/outreach-mail.yml@refs/heads/main';
export async function scheduledMailAllowed(token,action='mail-sync'){
 if(!['mail-sync','send-batch'].includes(action)||!token||token.length>18000)return false;
 try{
 const {payload}=await jwtVerify(token,keys,{issuer,audience:'https://nexbodyfit.com/api/outreach/'+action,algorithms:['RS256'],maxTokenAge:'10m'});
 return payload.repository_id==='1304702178'&&payload.repository_owner_id==='193237593'&&payload.ref==='refs/heads/main'&&payload.workflow_ref?.toLowerCase()===workflow&&['schedule','workflow_dispatch'].includes(payload.event_name);
 }catch{return false}
}
