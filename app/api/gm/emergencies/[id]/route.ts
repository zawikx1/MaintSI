import { requestIdPattern } from "@/lib/requests";
import { staffSession } from "@/lib/staff";
import { isSameOrigin } from "@/lib/supabase";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const { id } = await context.params;
  if (!requestIdPattern.test(id)) return new Response("Alert not found", { status: 404 });
  const session = await staffSession();
  if (session.state !== "authorized" || session.role !== "gm") {
    return new Response("GM access required", { status: session.state === "unavailable" ? 503 : 403 });
  }
  const input = await request.json().catch(() => null);
  if (input?.action !== "acknowledge" && (input?.action !== "resolve" ||
      typeof input.reason !== "string" || !input.reason.trim() || input.reason.length > 1000)) {
    return new Response("Invalid alert action", { status: 400 });
  }
  const result = await session.client.rpc("manage_emergency_alert", {
    p_alert: id, p_action: input.action, p_reason: input.action === "resolve" ? input.reason : null,
  }).maybeSingle();
  if (result.error) return new Response("Could not record alert action", { status: result.error.code === "42501" ? 403 : 503 });
  if (!result.data) return new Response("Alert unavailable for this action", { status: 409 });
  return Response.json(result.data, { headers: { "Cache-Control": "private, no-store" } });
}
