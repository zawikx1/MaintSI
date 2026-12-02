import { staffSession } from "@/lib/staff";
import { requestIdPattern } from "@/lib/requests";
import { isSameOrigin } from "@/lib/supabase";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const { id } = await context.params;
  if (!requestIdPattern.test(id)) return new Response("Request not found", { status: 404 });

  const session = await staffSession();
  if (session.state === "anonymous") return new Response("Sign in first", { status: 401 });
  if (session.state === "forbidden" || (session.state === "authorized" && session.role !== "gm")) {
    return new Response("GM access required", { status: 403 });
  }
  if (session.state !== "authorized") return new Response("Staff access unavailable", { status: 503 });

  const { data, error } = await session.client.rpc("acknowledge_maintenance_request", { p_request: id }).maybeSingle();
  if (error?.code === "42501") return new Response("GM access required", { status: 403 });
  if (error) return new Response("Acknowledgment unavailable", { status: 503 });
  if (!data) return new Response("Request not found", { status: 404 });
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
