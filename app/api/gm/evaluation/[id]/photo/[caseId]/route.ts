import { staffSession } from "@/lib/staff";
import { requestIdPattern } from "@/lib/requests";
export async function GET(_req:Request,context:{params:Promise<{id:string;caseId:string}>}) {
  const {id,caseId}=await context.params;
  const staff=await staffSession();
  if(staff.state!=="authorized"||staff.role!=="gm"||!requestIdPattern.test(id)||!/^[a-zA-Z0-9._-]{1,60}$/.test(caseId)) return new Response("Unavailable",{status:404});
  const permission=await staff.client.from("pilot_evaluators").select("user_id").maybeSingle();
  if(permission.error||!permission.data) return new Response("Unavailable",{status:404});
  const record=await staff.client.from("pilot_evaluations").select("evidence").eq("id",id).maybeSingle();
  const evidence=record.data?.evidence;
  const path=`${id}/${caseId}.jpg`;
  if(record.error||!Array.isArray(evidence)||!evidence.some(e=>e.case_id===caseId&&e.photo_path===path)) return new Response("Image unavailable",{status:404});
  const {data,error}=await staff.client.storage.from("evaluation-photos").download(path);
  if(error||!data) return new Response("Image unavailable",{status:503});
  return new Response(await data.arrayBuffer(),{headers:{"Content-Type":"image/jpeg","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
}
