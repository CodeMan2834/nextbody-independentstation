import {randomBytes,createHash} from 'node:crypto';
import {database,statement} from '../src/lib/outreach/store.mjs';
const db=database(), token=randomBytes(32).toString('hex');
const operation=process.argv[2]||'send';
if(!['send','sync'].includes(operation))throw Error('Use send or sync');
try{
 const hash=createHash('sha256').update(token).digest('hex');
 await db.execute(statement('INSERT OR REPLACE INTO outreach_sync VALUES(?,?)','internal-test:'+hash,String(Date.now()+120000)));
 const r=await fetch('https://nexbodyfit.com/api/outreach/internal-test',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({operation}),signal:AbortSignal.timeout(65000)});
 console.log(r.status,await r.text());if(!r.ok)process.exitCode=1;
}finally{db.close()}
