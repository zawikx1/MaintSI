import {configuration} from '../lib/ai/assessment.ts';
// Polls the existing authenticated durable-job API; never classifies in a detached promise.
configuration(process.env);
if(!process.env.CRON_SECRET?.trim())throw Error('Set CRON_SECRET in .env.local; restart Next.js with the same value');
const base=new URL(process.env.MAINTSI_WORKER_BASE_URL||'http://localhost:3000');
if(base.username||base.password||base.search||base.hash||base.pathname!=='/'||
 !(base.protocol==='https:'||(base.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(base.hostname))))throw Error('Invalid worker base URL');
const once=process.argv.includes('--once');
console.log('Assessment worker started. Keep this terminal open. Ctrl+C stops polling. No external notification worker is started.');
do {
 try{
  const r=await fetch(new URL('/api/internal/assessments',base),{headers:{Authorization:`Bearer ${process.env.CRON_SECRET}`},signal:AbortSignal.timeout(55000),redirect:'error'});
  const data=await r.json().catch(()=>null);
  const allowed=['idle','completed','sent_for_review','lease_lost','worker_error'];
  console.log(JSON.stringify({time:new Date().toISOString(),http_status:r.status,jobs:Array.isArray(data?.jobs)?data.jobs.filter(j=>allowed.includes(j)):undefined,
   error:r.ok?undefined:r.status===401?'worker_secret_mismatch':data?.error==='configuration_invalid'||data?.error==='configuration_missing'?data.error:'worker_call_failed'}));
 }catch{console.log(JSON.stringify({time:new Date().toISOString(),error:'worker_unreachable_or_timed_out',hint:'Check that Next.js is running and MAINTSI_WORKER_BASE_URL matches its port'}));}
 if(!once)await new Promise(resolve=>setTimeout(resolve,15000));
}while(!once);
