import { isSameOrigin, sessionClient } from "@/lib/supabase";
import { requestIdPattern } from "@/lib/requests";
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const form = await request.formData().catch(() => null);
  const id = String(form?.get("request") || "");
  const category = String(form?.get("category") || "");
  if (!requestIdPattern.test(id) || !["review", "visit", "work"].includes(category)) return new Response("Invalid update", { status: 400 });
  const client = await sessionClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const [member, record] = await Promise.all([
    client.from("memberships").select("role").eq("user_id", user.id).maybeSingle(),
    client.from("maintenance_requests").select("id").eq("id", id).eq("student_id", user.id).maybeSingle(),
  ]);
  if (member.error || record.error) return new Response("Could not verify access", { status: 503 });
  if (member.data?.role !== "student" || !record.data) return new Response("Forbidden", { status: 403 });
  const rpc = category === "review" ? "mark_review_notifications_read" : category === "work" ? "mark_work_notices_read" : "mark_visit_notices_read";
  const result = await client.rpc(rpc, { p_request: id });
  if (result.error) return new Response("Could not mark updates as read. Go back and try again.", { status: 503 });
  return new Response(null, { status: 303, headers: { Location: "/student/updates", "Cache-Control": "no-store" } });
}
