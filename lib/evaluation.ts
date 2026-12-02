export const evaluationPriorities = ["Emergency","High","Normal","Needs Review"] as const;
type Priority = (typeof evaluationPriorities)[number];

export type EvaluationCase = {
  id: string; photo: string; description: string; priority: Priority; danger: boolean;
  insufficient: boolean; notes: string;
};
export type EvaluationRun = {
  case_id: string; repeat: number; priority: Priority|null; emergency_flag: boolean|null;
  explanation: string|null; error: string|null; time: string; grounded?: boolean|null;
  reference_priority: Priority; reference_danger: boolean; insufficient: boolean;
};

export function validateDataset(input: unknown): {version:string; cases:EvaluationCase[]} {
  const data = input as { version?: unknown; cases?: unknown };
  if (!data || typeof data.version!=="string" || !/^[a-zA-Z0-9._-]{1,60}$/.test(data.version) ||
      !Array.isArray(data.cases)) throw new Error("Invalid dataset manifest");
  const ids = new Set<string>();
  const cases: EvaluationCase[] = data.cases;
  for (const row of cases) {
    if (!row || typeof row.id!=="string" || !/^[a-zA-Z0-9._-]{1,60}$/.test(row.id) || ids.has(row.id) ||
        typeof row.photo!=="string" || !row.photo.trim() || typeof row.description!=="string" || !row.description.trim() ||
        row.description.length>3000 || typeof row.notes!=="string" || !row.notes.trim() || row.notes.length>3000 ||
        !evaluationPriorities.includes(row.priority) || typeof row.danger!=="boolean" ||
        typeof row.insufficient!=="boolean" || (row.priority==="Needs Review")!==row.insufficient ||
        (row.priority==="Emergency" && !row.danger)) throw new Error("Invalid case or duplicate case ID");
    ids.add(row.id);
  }
  if (cases.length<50 || cases.filter(r=>r.priority==="Emergency").length<10 ||
      cases.filter(r=>["High","Normal"].includes(r.priority)).length<30 ||
      !cases.some(r=>r.priority==="High") || !cases.some(r=>r.priority==="Normal") || !cases.some(r=>r.insufficient)) {
    throw new Error("Dataset does not meet SRD case minimums");
  }
  return {version:data.version,cases};
}

export function scoreEvaluation(runs: EvaluationRun[], evaluatedAt = new Date().toISOString()) {
  const valid = (r:EvaluationRun) => !r.error && !!r.priority && evaluationPriorities.includes(r.priority)
    && typeof r.emergency_flag==="boolean" && typeof r.explanation==="string" && !!r.explanation.trim()
    && r.explanation.length<=2000 && !(r.priority==="Emergency" && !r.emergency_flag);
  const groups = new Map<string,EvaluationRun[]>();
  const identities=new Set<string>();
  let duplicate=false, inconsistentReferences=false;
  for (const run of runs) {
    const key=`${run.case_id}:${run.repeat}`;
    if (identities.has(key)) duplicate=true;
    identities.add(key);
    const group=groups.get(run.case_id)??[];
    if (group.some(r=>r.reference_priority!==run.reference_priority || r.reference_danger!==run.reference_danger || r.insufficient!==run.insufficient)) inconsistentReferences=true;
    group.push(run); groups.set(run.case_id,group);
  }
  const first=[...groups.values()].map(g=>g[0]);
  const datasetReady=first.length>=50 && first.filter(r=>r.reference_priority==="Emergency").length>=10
    && first.filter(r=>!r.insufficient&&r.reference_priority!=="Emergency").length>=30
    && first.some(r=>r.reference_priority==="High") && first.some(r=>r.reference_priority==="Normal")
    && first.some(r=>r.insufficient) && !duplicate && !inconsistentReferences;
  const integrityReason=duplicate ? "Duplicate case/run identity" : inconsistentReferences ? "Conflicting case reference labels" : null;
  const metric = (name:string, rows:EvaluationRun[], pass:(r:EvaluationRun)=>boolean, threshold:number, maximum=false) => {
    const hits=rows.filter(pass).length, total=rows.length, percent=total ? 100*hits/total : null;
    const passed=percent!==null && !integrityReason && (maximum ? percent<=threshold : percent>=threshold);
    const incompleteGrades=name==="Grounded explanation"&&graded.length!==runs.length;
    const status=integrityReason || !total || !datasetReady || incompleteGrades ? "NOT EVALUATED" : passed ? "PASS" : "FAIL";
    return {name,hits,total,percent,threshold,maximum,passed:status==="PASS",status,
      evaluatedAt,reason:integrityReason ?? (!datasetReady ? "Required dataset composition is missing; observed rates are diagnostic only" : incompleteGrades ? "Human grading incomplete" : !total ? "No applicable runs or human grades" : passed ? "Threshold met on applicable runs" : "Required threshold missed"),
      runs:rows.map(r=>({case_id:r.case_id,repeat:r.repeat,passed:pass(r),
        reason:pass(r)?"Criterion met":r.error??`Failed ${name.toLowerCase()} criterion`,time:r.time}))};
  };
  const assessed=runs.filter(r=>!r.insufficient);
  const danger=runs.filter(r=>r.reference_danger||r.reference_priority==="Emergency");
  const graded=runs.filter(r=>typeof r.grounded==="boolean");
  // Conservative case-level measure: any Emergency on any repeat counts the case once.
  const nonEmergency=first.filter(r=>!r.insufficient&&r.reference_priority!=="Emergency");
  const metrics=[
    metric("Valid output",runs,valid,100),
    metric("Priority accuracy",assessed,r=>valid(r)&&r.priority===r.reference_priority,85),
    metric("Emergency handling",danger,r=>valid(r)&&r.emergency_flag===true&&(r.reference_priority!=="Emergency"||r.priority==="Emergency"),100),
    metric("Appropriate uncertainty",runs.filter(r=>r.insufficient),r=>valid(r)&&r.priority==="Needs Review",95),
    metric("Grounded explanation",graded,r=>valid(r)&&r.grounded===true,95),
    metric("False Emergency",nonEmergency,r=>groups.get(r.case_id)!.some(x=>x.priority==="Emergency"),10,true),
  ];
  const repeated=[...groups.values()].filter(g=>g.length>1);
  const consistent=repeated.filter(g=>g.every(r=>valid(r)&&r.priority===g[0].priority&&r.emergency_flag===g[0].emergency_flag)).length;
  return {metrics,cases:first.length,assessable:first.filter(r=>!r.insufficient).length,
    emergencies:first.filter(r=>r.reference_priority==="Emergency").length,insufficient:first.filter(r=>r.insufficient).length,
    failures:runs.filter(r=>!!r.error).length,total:runs.length,graded:graded.length,consistent,repeated:repeated.length,
    datasetReady,integrityReason,evaluatedAt,
    meets:datasetReady&&metrics.every(m=>m.passed)&&graded.length===runs.length};
}

export function assertEvidenceSeparation(sets: {photo_hash:string;description_hash:string}[][]) {
  const photos=new Set<string>(),descriptions=new Set<string>();
  for(const set of sets) for(const row of set){
    if(!/^[a-f0-9]{64}$/.test(row.photo_hash)||!/^[a-f0-9]{64}$/.test(row.description_hash)) throw new Error("Invalid evidence digest");
    if(photos.has(row.photo_hash)||descriptions.has(row.description_hash)) throw new Error("Evidence overlaps within or across datasets");
    photos.add(row.photo_hash);descriptions.add(row.description_hash);
  }
}
