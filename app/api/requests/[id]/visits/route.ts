import { requestIdPattern } from "@/lib/requests";
import { isSameOrigin, sessionClient } from "@/lib/supabase";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const { id } = await context.params;
  if (!requestIdPattern.test(id)) return new Response("Invalid request", { status: 400 });
  const client = await sessionClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const body = await request.json().catch(() => null);
  if (body?.action === "read" || body?.action === "read_work") {
    const { error } = await client.rpc(body.action === "read_work" ? "mark_work_notices_read" : "mark_visit_notices_read", { p_request: id });
    return new Response(null, { status: error ? 503 : 204 });
  }
  const dateTime = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!body || typeof body.key !== "string" || !requestIdPattern.test(body.key) ||
      !["propose","reschedule","confirm","change","cancel"].includes(body.action) ||
      (body.visit != null && (typeof body.visit !== "string" || !requestIdPattern.test(body.visit))) ||
      (body.message != null && (typeof body.message !== "string" || body.message.length > 1000)) ||
      (["propose","reschedule"].includes(body.action) &&
        (![body.start,body.end].every(value => typeof value === "string" && dateTime.test(value)) ||
         ![body.start,body.end].every(value => {
           const parsed = new Date(value+"Z");
           return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,16)===value;
         })))) return new Response("Check the visit form and date", { status: 400 });
  const timed = body.action === "propose" || body.action === "reschedule";
  const { error } = await client.rpc("act_on_visit", {
    p_request: id, p_visit: body.visit ?? null, p_key: body.key, p_action: body.action,
    p_start: timed ? body.start : null, p_end: timed ? body.end : null, p_message: body.message ?? null,
  });
  if (!error) return new Response(null, { status: 204 });
  const status = ({ "42501":403, "22023":400, "55000":409, "23505":409 } as Record<string,number>)[error.code] ?? 503;
  return new Response(status === 503 ? "Could not save visit" : status === 403 ? "Visit access denied" : status === 400 ? "Check the visit window or reason" :
    "The request or visit is no longer eligible. Reload and check its status.", { status });
}
