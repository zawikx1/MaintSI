import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { isSameOrigin, sessionClient, storageAdmin } from "@/lib/supabase";
import { configuredDangerGroups, detectsReportedDanger } from "@/lib/ai/assessment";
import { priorities, requestIdPattern } from "@/lib/requests";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const { id } = await context.params;
  if (!requestIdPattern.test(id)) return new Response("Invalid request", { status: 400 });
  const client = await sessionClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const form = request.headers.get("content-type")?.includes("application/json")
    ? await request.json().then(input => {
      if (typeof input?.explanation !== "string" || typeof input.flag !== "boolean") return null;
      const legacy = new FormData();
      legacy.set("kind", "correct");
      legacy.set("key", request.headers.get("Idempotency-Key") ?? randomUUID());
      legacy.set("body", input.explanation);
      legacy.set("priority", String(input.priority ?? ""));
      legacy.set("flag", input.flag ? "yes" : "no");
      return legacy;
    }).catch(() => null)
    : await request.formData().catch(() => null);
  if (!form) return new Response("Invalid form", { status: 400 });
  const read = (field: string) => String(form.get(field) ?? "").trim();
  const kind = read("kind");
  // A real HTML form must work before hydration or when browser scripts fail.
  // Fetch clients keep the existing 204 contract; browser POSTs redirect only after saving.
  const savedResponse = () => request.headers.get("sec-fetch-mode") === "navigate"
    ? new Response(null, { status: 303, headers: {
      Location: ["student_report", "answer", "mark_read"].includes(kind) ? `/requests/${id}/review#request-review` : `/gm/${id}#request-review`,
      "Cache-Control": "no-store",
    } })
    : new Response(null, { status: 204 });
  if (kind === "mark_read") {
    const result = await client.rpc("mark_review_notifications_read", { p_request: id });
    return result.error ? new Response("Could not mark notifications as read", { status: 503 }) : savedResponse();
  }
  const studentAction = ["student_report", "answer"].includes(kind);
  const [member, visible] = await Promise.all([
    client.from("memberships").select("role").eq("user_id", user.id).maybeSingle(),
    client.from("maintenance_requests").select("student_id").eq("id", id).maybeSingle(),
  ]);
  if (member.error || visible.error) return new Response("Could not verify access", { status: 503 });
  if (!visible.data || (studentAction ? member.data?.role !== "student" || visible.data.student_id !== user.id
      : member.data?.role !== "gm")) return new Response("Forbidden", { status: 403 });
  const key = read("key"), body = read("body"), notes = read("notes"), priority = read("priority");
  if (!requestIdPattern.test(key) || !body || body.length > 3000 || notes.length > 1000 ||
      (priority && !priorities.some(value => value === priority))) return new Response("Check the review form", { status: 400 });

  let danger = false;
  if (studentAction) {
    try { danger = detectsReportedDanger(body, configuredDangerGroups(process.env)); }
    catch { console.error("Invalid configured danger phrase groups"); }
  }
  const admin = storageAdmin();
  const photo = form.get("photo");
  let path: string | null = null;
  if (studentAction && photo instanceof File && photo.size) {
    if (photo.size > 3 * 1024 * 1024) return new Response("Photo must be 3 MB or smaller", { status: 400 });
    let jpeg;
    try {
      const input = sharp(Buffer.from(await photo.arrayBuffer()), { limitInputPixels: 24000000 });
      if (!["jpeg", "png", "webp"].includes((await input.metadata()).format ?? "")) throw new Error();
      jpeg = await input.rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg().toBuffer();
    } catch { return new Response("Choose a valid JPEG, PNG, or WebP image", { status: 400 }); }
    path = `${user.id}/review/${key}.jpg`;
    const stored = await admin.storage.from("request-photos").upload(path, jpeg, { contentType: "image/jpeg" });
    if (stored.error && !["409", "Duplicate", "ResourceAlreadyExists"].includes(String(stored.error.statusCode ?? stored.error.message))) {
      return new Response("Could not store the photo", { status: 503 });
    }
  }
  const result = await admin.rpc("submit_review_action", {
    p_actor: user.id, p_request: id, p_key: key, p_kind: kind, p_body: body,
    p_notes: notes || null, p_photo: path, p_priority: priority || null, p_flag: read("flag") === "yes",
    p_safety: read("safety") === "on", p_danger: danger,
  });
  if (result.error) {
    const status = ({ "42501": 403, "22023": 400, "55000": 409, "23505": 409 } as Record<string, number>)[result.error.code] ?? 503;
    return new Response(status === 503 ? "Could not save review action" : result.error.message, { status });
  }
  return savedResponse();
}
