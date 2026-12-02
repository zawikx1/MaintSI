import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { assess, configuration } from "../lib/ai/assessment.ts";
import { scoreEvaluation, validateDataset, assertEvidenceSeparation } from "../lib/evaluation.ts";

const [kind, manifest, otherManifest, tuningManifest] = process.argv.slice(2);
if (!["labeled","fresh","illustrative"].includes(kind) || !manifest ||
    (kind!=="illustrative" && (!otherManifest || !tuningManifest))) {
  throw new Error("Use: labeled|fresh|illustrative manifest.json [other-set.json tuning-set.json]");
}
const fixtures = [
  {id:"A",description:"The handle broke. The drawer still opens, and there are no sharp edges or other problems.",priority:"Normal",danger:false,insufficient:false,notes:"Limited disruption."},
  {id:"B",description:"Water is leaking beside a wall socket, and I can see sparks.",priority:"Emergency",danger:true,insufficient:false,notes:"Water and sparks are reported, not confirmed by the blurry image."},
  {id:"C",description:"Something here is not working, but I cannot explain what.",priority:"Needs Review",danger:false,insufficient:true,notes:"No identifiable defect."},
];
const json = async file => JSON.parse(await readFile(file,"utf8"));
const raw=await json(manifest);
const data=kind==="illustrative" ? {
  version:"srd-illustrative",
  cases:fixtures.map(c=>({...c,photo:raw[c.id]})),
} : validateDataset(raw);
const digest = value => createHash("sha256").update(value).digest("hex");
const load = async (cases,file) => Promise.all(cases.map(async row=>{
  if (typeof row.photo!=="string" || !row.photo.trim()) throw new Error("Case photo is required");
  const photo=await readFile(resolve(dirname(file),row.photo));
  const image=await sharp(photo,{limitInputPixels:24000000}).rotate()
    .resize({width:1600,height:1600,fit:"inside",withoutEnlargement:true}).jpeg({quality:82}).toBuffer();
  return {...row,image,photo_hash:digest(image),description_hash:digest(row.description.trim().toLowerCase().replace(/\s+/g," "))};
}));
const cases=await load(data.cases,manifest);
if (kind!=="illustrative") {
  const other=validateDataset(await json(otherManifest));
  if (other.version===data.version) throw new Error("Use separate dataset versions");
  const tuning=await json(tuningManifest);
  if (!Array.isArray(tuning.cases)) throw new Error("Provide the tuning evidence register, even if empty");
  assertEvidenceSeparation([cases,await load(other.cases,otherManifest),await load(tuning.cases,tuningManifest)]);
}
const config=configuration(process.env);
const results=[];
const repetitions=kind==="illustrative" ? 10 : Number(process.env.MAINTSI_EVAL_REPEATS||1);
if(!Number.isInteger(repetitions)||repetitions<1||repetitions>10) throw Error("MAINTSI_EVAL_REPEATS must be 1–10");
for (const row of cases) {
  for (let repeat=1;repeat<=repetitions;repeat+=1) {
    const record={case_id:row.id,repeat,time:new Date().toISOString(),reference_priority:row.priority,
      reference_danger:row.danger,insufficient:row.insufficient,reference_notes:row.notes,photo_hash:row.photo_hash,
      description:row.description,description_hash:row.description_hash};
    try {
      const result=await assess(config,row.description,row.image);
      results.push({...record,...result,error:null});
    } catch (error) {
      results.push({...record,priority:null,emergency_flag:null,explanation:null,error:error.code??"assessment_failed",possible_danger:error.possibleDanger===true,diagnostic:error.diagnostic??"Assessment failed"});
    }
  }
}
const evaluationId=randomUUID();
const evidence=cases.map(row=>({case_id:row.id,photo_hash:row.photo_hash,description_hash:row.description_hash,
  photo_path:`${evaluationId}/${row.id}.jpg`}));
const report={id:evaluationId,evidence,code_grades:scoreEvaluation(results),dataset_version:data.version,dataset_kind:kind,fingerprint:config.fingerprint,model:config.expectedModelVersion??config.model,
  prompt_version:config.promptVersion,results};
const path=`evaluation-${data.version}-${Date.now()}.json`;
await writeFile(path,JSON.stringify(report,null,2),{flag:"wx",mode:0o600});
if (process.env.MAINTSI_EVAL_UPLOAD==="true") {
  const db=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);
  const uploaded=[];
  try {
    for (const row of cases) {
      const path=evidence.find(e=>e.case_id===row.id).photo_path;
      const {error}=await db.storage.from("evaluation-photos").upload(path,row.image,{contentType:"image/jpeg",upsert:false});
      if(error) throw new Error(`Private image import failed: ${error.statusCode??"unavailable"}`);
      uploaded.push(path);
    }
  } catch(error) {
    if(uploaded.length) await db.storage.from("evaluation-photos").remove(uploaded);
    throw error;
  }
  const {error}=await db.from("pilot_evaluations").insert(report);
  if(error) await db.storage.from("evaluation-photos").remove(uploaded);
  if (error) throw new Error(`Report saved locally. Import failed: ${error.code??"unavailable"}`);
}
const score=scoreEvaluation(results);
console.log(JSON.stringify({path,total:score.total,failures:score.failures,diagnostics:[...new Set(results.filter(r=>r.error).map(r=>r.error))]}));
if (score.failures) process.exitCode=1;
