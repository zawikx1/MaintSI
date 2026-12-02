import { scoreEvaluation, type EvaluationRun } from "@/lib/evaluation";
import { requestIdPattern } from "@/lib/requests";
import { staffSession } from "@/lib/staff";
import { isSameOrigin } from "@/lib/supabase";

export async function GET(_req:Request, context:{params:Promise<{id:string}>}) {
  const {id}=await context.params;
  const staff=await staffSession();
  if (staff.state!=="authorized" || staff.role!=="gm" || !requestIdPattern.test(id)) return new Response("Unavailable",{status:404});
  const [evaluation,grades]=await Promise.all([
    staff.client.from("pilot_evaluations").select("*").eq("id",id).maybeSingle(),
    staff.client.from("pilot_grounding_grades").select("*").eq("evaluation_id",id),
  ]);
  if (evaluation.error || grades.error) return new Response("Export unavailable",{status:503});
  if (!evaluation.data) return new Response("Unavailable",{status:404});
  const runs=(evaluation.data.results as EvaluationRun[]).map(r=>({...r,grounded:grades.data?.find(g=>g.case_id===r.case_id&&g.repeat===r.repeat)?.grounded}));
  return Response.json({evaluation:evaluation.data,grades:grades.data,grading:scoreEvaluation(runs)},{headers:{
    "Cache-Control":"private, no-store","Content-Disposition":`attachment; filename="evaluation-${id}.json"`,
  }});
}

export async function POST(req:Request,context:{params:Promise<{id:string}>}) {
  if (!isSameOrigin(req)) return new Response("Forbidden",{status:403});
  const {id}=await context.params;
  const staff=await staffSession();
  if (staff.state!=="authorized" || staff.role!=="gm" || !requestIdPattern.test(id)) return new Response("Unavailable",{status:404});
  const form=await req.formData().catch(()=>null);
  const caseId=form?.get("case"), notes=form?.get("notes"), repeat=Number(form?.get("repeat")), grade=form?.get("grade");
  if (typeof caseId!=="string" || !/^[a-zA-Z0-9._-]{1,60}$/.test(caseId) || typeof notes!=="string" || !notes.trim() || notes.length>1000 ||
      !Number.isInteger(repeat) || repeat<1 || repeat>100 || (grade!=="pass"&&grade!=="fail")) return new Response("Invalid grade",{status:400});
  const {error}=await staff.client.rpc("grade_pilot_explanation",{p_evaluation:id,p_case:caseId,p_repeat:repeat,
    p_grounded:grade==="pass",p_notes:notes});
  if (error) return new Response("Grade unavailable",{status:error.code==="42501"?403:400});
  return new Response(null,{status:303,headers:{Location:`/gm/evaluation?run=${id}#case-${caseId}-${repeat}`}});
}
