import { staffSession } from "@/lib/staff";
import { isSameOrigin } from "@/lib/supabase";
import { requestIdPattern } from "@/lib/requests";

export async function POST(request:Request,context:{params:Promise<{id:string}>}) {
  if (!isSameOrigin(request)) return new Response("Forbidden",{status:403});
  const {id}=await context.params;
  const session=await staffSession();
  if (session.state!=="authorized" || session.role!=="gm") return new Response("GM access required",{status:403});
  const form=await request.formData().catch(()=>null);
  const reason=form?.get("reason");
  if (!requestIdPattern.test(id) || typeof reason!=="string" || !reason.trim() || reason.length>1000) return new Response("Invalid approval",{status:400});
  const {data,error}=await session.client.rpc("approve_emergency_delivery",{p_key:id,p_reason:reason});
  if (error || !data) return new Response("Approval unavailable. Reload and check alert status.",{status:409});
  return new Response(null,{status:303,headers:{Location:"/gm"}});
}
