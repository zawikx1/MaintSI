import { requestIdPattern } from "@/lib/requests";
import { sessionClient } from "@/lib/supabase";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (!requestIdPattern.test(id)) return new Response(null, { status: 404, headers });
  const client = await sessionClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return new Response(null, { status: 404, headers });
  const { data } = await client.from("maintenance_work_events").select("photo_path").eq("id", id).maybeSingle();
  if (!data?.photo_path) return new Response(null, { status: 404, headers });
  const photo = await client.storage.from("request-photos").download(data.photo_path);
  if (photo.error || !photo.data) return new Response(null, { status: 404, headers });
  return new Response(photo.data, { headers: { ...headers, "Content-Type": "image/jpeg" } });
}
