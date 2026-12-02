import sharp from "sharp";
import { isSameOrigin, sessionClient, storageAdmin } from "@/lib/supabase";
import { configuredDangerGroups, detectsReportedDanger } from "@/lib/ai/assessment";
import { requestIdPattern } from "@/lib/requests";

const gmActions = ["start","progress","internal","resolve"];
const studentActions = ["confirm","reopen","feedback"];

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const { id } = await context.params;
  if (!requestIdPattern.test(id)) return new Response("Invalid request", { status: 400 });
  const client = await sessionClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  if (Number(request.headers.get("content-length")) > 3 * 1024 * 1024 + 32768) {
    return new Response("Photo must be 3 MB or smaller", { status: 413 });
  }

  const form = await request.formData().catch(() => null);
  if (!form) return new Response("Invalid form", { status: 400 });
  const read = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const kind = read("kind"), key = read("key"), resolution = read("resolution");
  const title = read("title"), body = read("body"), evidence = read("evidence"), rating = read("rating");
  const studentAction = studentActions.includes(kind);
  if ((!studentAction && !gmActions.includes(kind)) || !requestIdPattern.test(key) ||
      (studentAction && !requestIdPattern.test(resolution)) || title.length > 120 ||
      body.length > 3000 || evidence.length > 2000 ||
      (kind === "feedback" && !/^[1-5]$/.test(rating))) return new Response("Check the maintenance form", { status: 400 });

  const [member, visible] = await Promise.all([
    client.from("memberships").select("role").eq("user_id", user.id).maybeSingle(),
    client.from("maintenance_requests").select("student_id").eq("id", id).maybeSingle(),
  ]);
  if (member.error || visible.error) return new Response("Could not verify access", { status: 503 });
  if (!visible.data || (studentAction ? member.data?.role !== "student" || visible.data.student_id !== user.id :
    member.data?.role !== "gm")) return new Response("Forbidden", { status: 403 });

  const admin = storageAdmin();
  const photo = form.get("photo");
  let path: string | null = null;
  if (photo instanceof File && photo.size) {
    if (!["progress","internal","resolve","reopen"].includes(kind) || photo.size > 3 * 1024 * 1024) {
      return new Response("Choose an allowed photo of 3 MB or less", { status: 400 });
    }
    let jpeg;
    try {
      const input = sharp(Buffer.from(await photo.arrayBuffer()), { limitInputPixels: 24000000 });
      if (!["jpeg","png","webp"].includes((await input.metadata()).format ?? "")) throw new Error();
      jpeg = await input.rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg().toBuffer();
    } catch { return new Response("Choose a valid JPEG, PNG, or WebP photo", { status: 400 }); }
    path = `${user.id}/work/${key}.jpg`;
    const stored = await admin.storage.from("request-photos").upload(path, jpeg, { contentType: "image/jpeg" });
    if (stored.error) {
      const error = stored.error;
      // Allow an identical retry after upload succeeded but its response was lost.
      if (!["409", "Duplicate", "ResourceAlreadyExists"].includes(String(error.statusCode ?? error.message))) {
        return new Response("Could not store the photo", { status: 503 });
      }
      const original = await admin.storage.from("request-photos").download(path);
      if (!original.data || !jpeg.equals(Buffer.from(await original.data.arrayBuffer()))) {
        return new Response("The uploaded photo has changed. Reopen the form and try again.", { status: 409 });
      }
    }
  }

  let danger = false;
  if (kind === "reopen") {
    try { danger = detectsReportedDanger(body, configuredDangerGroups(process.env)); }
    catch { console.error("Invalid configured danger phrase groups"); }
  }
  const { error } = await admin.rpc("act_on_maintenance_work", {
    p_actor: user.id, p_request: id, p_key: key, p_kind: kind,
    p_resolution: studentAction ? resolution : null, p_title: title || null, p_body: body || null,
    p_evidence: evidence || null, p_photo: path, p_rating: kind === "feedback" ? Number(rating) : null, p_danger: danger,
  });
  if (!error) return new Response(null, { status: 204 });
  const status = ({ "42501":403, "22023":400, "55000":409, "23505":409 } as Record<string,number>)[error.code] ?? 503;
  return new Response(status === 503 ? "Could not save maintenance update" : status === 403 ? "Maintenance access denied" : error.message,
    { status });
}
