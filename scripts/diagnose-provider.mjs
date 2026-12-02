import sharp from 'sharp';
import {writeFile} from 'node:fs/promises';
import {assess,configuration} from '../lib/ai/assessment.ts';
// Explicit synthetic diagnostic, never inserted into maintenance records or acceptance datasets.
const report={time:new Date().toISOString(),live_success:false,synthetic:true};
try {
 const config=configuration(process.env);
 Object.assign(report,{provider:config.provider,endpoint:config.endpoint,model:config.model,prompt_version:config.promptVersion,expected_model_version:config.expectedModelVersion??config.model,fingerprint:config.fingerprint});
 const jpeg=await sharp({create:{width:128,height:128,channels:3,background:'#888888'}}).jpeg().toBuffer();
 const started=Date.now();
 report.output=await assess(config,'Synthetic diagnostic: Something is not working, but I cannot identify what. The image is a uniform gray square, with no identifiable defect.',jpeg);
 report.duration_ms=Date.now()-started;report.live_success=true;
 report.note='One real synthetic inference; does not demonstrate acceptance accuracy or SRD A/B/C performance.';
} catch(error){report.error=error.code??'diagnostic_failed';report.provider_status=error.providerStatus;report.provider_reason=error.providerReason;report.observed_model_version=error.observedModelVersion;report.detail=error.diagnostic??'Missing/invalid configuration or local diagnostic failure';process.exitCode=1;}
await writeFile('provider-diagnostic.json',JSON.stringify(report,null,2),{mode:0o600});
console.log(JSON.stringify(report));
