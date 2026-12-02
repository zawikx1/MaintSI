// Trusted administrator command. Does not create GM/AUI release approval or enable automatic mode.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import sharp from 'sharp';
import {createClient} from '@supabase/supabase-js';
import {scoreEvaluation,validateDataset,assertEvidenceSeparation} from '../lib/evaluation.ts';
const [labeledId,freshId,tuningPath]=process.argv.slice(2);
if(![labeledId,freshId].every(id=>/^[a-f0-9-]{36}$/.test(id??''))||labeledId===freshId||!tuningPath) throw Error('Use: labeled-evaluation-UUID fresh-evaluation-UUID tuning-register.json');
const labelApproval=process.env.MAINTSI_EVAL_LABEL_APPROVAL_REFERENCE?.trim();
if(!labelApproval) throw Error('Provide the real human label approval reference in MAINTSI_EVAL_LABEL_APPROVAL_REFERENCE');
const hash=x=>createHash('sha256').update(x).digest('hex');
const normalize=x=>x.trim().toLowerCase().replace(/\s+/g,' ');
const tuningRaw=await readFile(tuningPath,'utf8'), tuning=JSON.parse(tuningRaw);
if(!Array.isArray(tuning.cases)) throw Error('Tuning register cases required, including an explicit empty register');
const reserved=[];
for(const row of tuning.cases){
 if(typeof row.description!=='string'||!row.description.trim()||typeof row.photo!=='string') throw Error('Invalid tuning case');
 const image=await sharp(await readFile(resolve(dirname(tuningPath),row.photo)),{limitInputPixels:24000000}).rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).jpeg({quality:82}).toBuffer();
 reserved.push({photo_hash:hash(image),description_hash:hash(normalize(row.description))});
}
const db=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);
const reports=[];
for(const [id,kind] of [[labeledId,'labeled'],[freshId,'fresh']]){
 const {data:e,error}=await db.from('pilot_evaluations').select('*').eq('id',id).single();
 const {data:grades,error:gradeError}=await db.from('pilot_grounding_grades').select('*').eq('evaluation_id',id);
 if(error||gradeError||e.dataset_kind!==kind) throw Error('Evaluation unavailable or wrong dataset kind');
 const cases=[...new Map(e.results.map(r=>[r.case_id,r])).values()];
 validateDataset({version:e.dataset_version,cases:cases.map(r=>({id:r.case_id,photo:r.photo_hash,description:r.description,priority:r.reference_priority,danger:r.reference_danger,insufficient:r.insufficient,notes:r.reference_notes}))});
 if(e.evidence.length!==cases.length) throw Error('Complete private image evidence required');
 for(const row of cases){
  const image=e.evidence.find(x=>x.case_id===row.case_id);
  if(!image||image.photo_hash!==row.photo_hash||image.description_hash!==hash(normalize(row.description))) throw Error('Evidence metadata mismatch');
  const {data,error}=await db.storage.from('evaluation-photos').download(image.photo_path);
  if(error||hash(Buffer.from(await data.arrayBuffer()))!==image.photo_hash) throw Error('Original photo missing or changed');
 }
 const runs=e.results.map(r=>({...r,grounded:grades.find(g=>g.case_id===r.case_id&&g.repeat===r.repeat)?.grounded}));
 const score=scoreEvaluation(runs);
 if(!score.meets) throw Error(`${kind}: incomplete or failing acceptance results`);
 reports.push({e,score,grades});
}
const [l,f]=reports;
if(l.e.fingerprint!==f.e.fingerprint||l.e.dataset_version===f.e.dataset_version||l.e.model!==f.e.model||l.e.prompt_version!==f.e.prompt_version) throw Error('Configuration or version mismatch');
assertEvidenceSeparation([reserved,...reports.map(r=>r.e.evidence)]);
const names=['valid_output_pct','priority_accuracy_pct','danger_handling_pct','uncertainty_pct','grounding_pct','false_emergency_pct'];
for(const {e,score,grades} of reports){
 const metrics=Object.fromEntries(score.metrics.map((m,i)=>[names[i],m.percent]));
 const {error}=await db.from('pilot_evaluation_seals').insert({evaluation_id:e.id,scorer_version:'srd-v10',label_approval_reference:labelApproval,tuning_register_hash:hash(tuningRaw),results_snapshot:e.results,evidence_snapshot:e.evidence,grade_count:grades.length,metrics,evaluated_at:score.evaluatedAt});
 if(error) throw Error(`Seal not saved: ${error.code??'unavailable'}; do not enable automatic mode`);
 console.log(JSON.stringify({evaluation_id:e.id,metrics,evaluated_at:score.evaluatedAt}));
}
console.log('Evidence sealed. Automatic operation still requires documented GM/AUI approval and matching unrevoked release row.');
