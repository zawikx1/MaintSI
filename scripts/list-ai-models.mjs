if(process.env.MAINTSI_AI_PROVIDER?.trim()!=='gemini'||!process.env.MAINTSI_AI_API_KEY?.trim())throw Error('Configure Gemini and its private API key first');
const models=[];let next;let pages=0;
try{
 do{
  pages++;
  const url=new URL('https://generativelanguage.googleapis.com/v1beta/models');if(next)url.searchParams.set('pageToken',next);
  const r=await fetch(url,{headers:{'x-goog-api-key':process.env.MAINTSI_AI_API_KEY.trim()},signal:AbortSignal.timeout(15000),redirect:'error'});
  if(!r.ok){console.log(JSON.stringify({live_success:false,http_status:r.status}));process.exitCode=1;break;}
  const body=await r.json();
  for(const m of body.models??[])if(typeof m.name==='string'&&/^models\/gemini-[a-zA-Z0-9.-]+$/.test(m.name)&&m.supportedGenerationMethods?.includes('generateContent'))models.push(m.name.slice(7));
  next=typeof body.nextPageToken==='string'?body.nextPageToken:undefined;
 }while(next&&models.length<500&&pages<20);
 console.log(JSON.stringify({models,notice:'Listing is discovery only, not successful image inference. Select explicitly; no model is automatically changed.'},null,2));
}catch{console.log(JSON.stringify({error:'model_discovery_unavailable'}));process.exitCode=1;}
