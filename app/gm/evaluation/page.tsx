import { StaffHeading, StaffConnections } from "@/components/staff-shell";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { campusTime } from "@/lib/format";
import { scoreEvaluation, type EvaluationRun } from "@/lib/evaluation";
import { requestIdPattern } from "@/lib/requests";
import { requireStaff } from "@/lib/staff";

type StoredRun = EvaluationRun & {description:string; reference_notes:string; photo_hash:string};

export default async function Evaluation({searchParams}:{searchParams:Promise<{run?:string;compare?:string;page?:string}>}) {
  const {client,role}=await requireStaff();
  if (role!=="gm") notFound();
  const permission=await client.from("pilot_evaluators").select("user_id").maybeSingle();
  if (permission.error) return <p role="alert">Evaluation access could not be verified.</p>;
  if (!permission.data) notFound();
  const params=await searchParams;
  const history=await client.from("pilot_evaluations").select("id,dataset_version,dataset_kind,model,prompt_version,created_at")
    .order("created_at",{ascending:false}).limit(100);
  if (history.error) return <p role="alert">Evaluation history unavailable.</p>;
  async function load(id:string|undefined) {
    if (!id || !requestIdPattern.test(id)) return null;
    const [record,grades]=await Promise.all([
      client.from("pilot_evaluations").select("*").eq("id",id).maybeSingle(),
      client.from("pilot_grounding_grades").select("case_id,repeat,grounded,notes,evaluator_id,created_at").eq("evaluation_id",id),
    ]);
    if (record.error || grades.error || !record.data) return null;
    const index=new Map(grades.data?.map(row=>[`${row.case_id}:${row.repeat}`,row]));
    const cases=(record.data.results as StoredRun[]).map(row=>{
      const grade=index.get(`${row.case_id}:${row.repeat}`);
      return {...row,grounded:grade?.grounded,gradeNotes:grade?.notes,gradeActor:grade?.evaluator_id,gradeTime:grade?.created_at};
    });
    return {record:record.data, cases, score:scoreEvaluation(cases)};
  }
  const [current,comparison]=await Promise.all([load(params.run??history.data?.[0]?.id),load(params.compare)]);
  return <>
    <StaffHeading title="AI evaluation" description="Compare evaluation runs and grade explanations against the original evidence." />
    <p className="mt-2 text-sm text-muted">Automatic operation requires separate GM and AUI approval for the active configuration.</p>
    {!history.data?.length ? <Card className="mt-4"><p>No evaluation runs imported.</p></Card> : <Card className="mt-4">
      <form action="/gm/evaluation" className="grid items-end gap-3 sm:grid-cols-3">
        <label>Evaluation run<select name="run" defaultValue={current?.record.id}>{history.data.map(r=><option key={r.id} value={r.id}>
          {r.dataset_version} · {r.dataset_kind} · {campusTime(r.created_at)}
        </option>)}</select></label>
        <label>Compare with<select name="compare" defaultValue={comparison?.record.id??""}><option value="">No comparison</option>
          {history.data.map(r=><option value={r.id} key={r.id}>{r.dataset_version} · {campusTime(r.created_at)}</option>)}</select></label>
        <Button>Show results</Button>
      </form>
    </Card>}
    {!current && !!history.data?.length && <p role="alert" className="mt-4">Selected evaluation run unavailable.</p>}
    {current && <Card className="mt-4">
      <h2 className="text-xl font-bold">Measured results</h2>
      <p className="mt-2 break-words text-sm">{current.record.model} · Prompt {current.record.prompt_version}</p>
      <p className="break-all text-xs text-muted">Configuration {current.record.fingerprint}</p>
      <p className="mt-2 text-sm">{current.score.cases} cases · {current.score.assessable} assessable · {current.score.emergencies} Emergency · {current.score.insufficient} insufficient</p>
      <p className="text-sm">Human grades {current.score.graded}/{current.score.total} · Dataset composition {current.score.datasetReady?"meets minimums":"incomplete"}</p>
      <p className="text-sm">Failed runs {current.score.failures}/{current.score.total} · Consistent repeated cases {current.score.consistent}/{current.score.repeated}</p>
      <p className="mt-2 font-semibold">{current.record.dataset_kind==="illustrative" ? "Illustrative scenarios only" :
        current.score.meets ? "Meets measured acceptance criteria for this dataset" : "Acceptance criteria incomplete or unmet"}</p>
      <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-label="Acceptance criteria">{current.score.metrics.map((m,i)=><section className="task-card" key={m.name}>
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold">{m.name}</h3><span className={`rounded-full px-2 py-1 text-xs font-bold ${m.status==="PASS"?"bg-emerald-50 text-emerald-900":m.status==="FAIL"?"bg-red-50 text-red-900":"bg-slate-100 text-muted"}`}>{m.status}</span></div>
        <p className="mt-4 text-3xl font-bold">{m.percent===null?"—":`${m.percent.toFixed(1)}%`}</p>
        <p className="mt-1 text-xs font-semibold text-muted">Required {m.maximum?"≤":"≥"} {m.threshold}% · {m.hits}/{m.total} applicable runs{m.maximum?" (distinct cases)":""}</p>
        <p className="mt-3 text-xs text-muted">{m.reason}</p>
        {comparison&&<p className="mt-2 text-xs">Comparison {comparison.score.metrics[i].percent?.toFixed(1)??"—"}%</p>}
        <details className="mt-2 text-xs"><summary>Measurement details</summary><p>Evaluated {campusTime(m.evaluatedAt)}</p><p>{m.maximum?"Cases with a false Emergency / distinct assessable non-emergency cases":"Successful / applicable runs"}</p></details>
      </section>)}</div>
      <a className="mt-3 inline-block font-semibold text-burgundy underline" href={`/api/gm/evaluation/${current.record.id}`}>Export results and grades</a>
    </Card>}
    {current && <Card className="mt-4"><h2 className="text-xl font-bold">Explanation grading</h2>
      <p className="mt-1 text-sm text-muted">Compare the original photo, student report and AI explanation. Every factual claim must be supported, distinguish reported from visible evidence, and support the outcome. Missing images must be restored before grading.</p>
      <ol className="mt-3 divide-y divide-line">{current.cases.map(row=><li key={`${row.case_id}-${row.repeat}`}
        id={`case-${row.case_id}-${row.repeat}`} className="space-y-2 py-4 text-sm">
        <p className="font-semibold">{row.case_id} · Run {row.repeat} · {campusTime(row.time)}</p>
        <p className="break-all text-xs text-muted">Photo SHA-256 {row.photo_hash}</p>
        <div className="grid gap-4 md:grid-cols-3">
          <div><h3 className="font-semibold">Original photo</h3>
          {Array.isArray(current.record.evidence)&&current.record.evidence.some((e:{case_id:string})=>e.case_id===row.case_id) ?
            <img src={`/api/gm/evaluation/${current.record.id}/photo/${row.case_id}`} alt={`Original evidence for ${row.case_id}`} className="mt-2 max-h-64 rounded-lg object-contain" /> : <p role="status">Original image unavailable for this legacy import.</p>}</div>
          <div><h3 className="font-semibold">Student report</h3><p>{row.description}</p></div>
          <div><h3 className="font-semibold">AI explanation</h3><p>{row.explanation??"No valid assessment"}</p></div>
        </div>
        <p>Reference: {row.reference_priority} · {row.reference_notes}</p>
        <p>Grounding review: {typeof row.grounded==="boolean"?(row.grounded?"PASS":"FAIL"):"NOT EVALUATED"}</p>
        <ul aria-label="Per-run criteria">{current.score.metrics.filter(m=>m.name!=="False Emergency").flatMap(m=>m.runs.filter(r=>r.case_id===row.case_id&&r.repeat===row.repeat).map(r=><li key={m.name}>{m.name}: {r.passed?"PASS":"FAIL"} · {r.reason}</li>))}</ul>
        <p>{row.error ?? `${row.priority} · Flag ${row.emergency_flag ? "on" : "off"} · ${row.explanation}`}</p>
        {typeof row.grounded==="boolean" ? <p>Grounding {row.grounded?"pass":"fail"} · {row.gradeNotes} · Actor {row.gradeActor} · {row.gradeTime?campusTime(row.gradeTime):""}</p> :
          row.explanation && Array.isArray(current.record.evidence) && current.record.evidence.some((e:{case_id:string})=>e.case_id===row.case_id) && <form action={`/api/gm/evaluation/${current.record.id}`} method="post" className="space-y-2">
            <input type="hidden" name="case" value={row.case_id} /><input type="hidden" name="repeat" value={row.repeat} />
            <label>Grounding decision<select name="grade" required defaultValue=""><option value="" disabled>Choose grade</option>
              <option value="pass">Pass</option><option value="fail">Fail</option>
            </select></label><label>Evidence notes<textarea name="notes" maxLength={1000} required rows={2} /></label>
            <Button>Save grade</Button>
          </form>}
      </li>)}</ol>
    </Card>}
    <StaffConnections current="/gm/evaluation" gm={role === "gm"} evaluator />
  </>;
}
