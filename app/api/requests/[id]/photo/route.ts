import { requestIdPattern } from "@/lib/requests";
import { sessionClient } from "@/lib/supabase";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const headers = { "Cache-Control": "private, no-store" };
  const notFound = () => new Response("Photo not found.", { status: 404, headers });
  if (!requestIdPattern.test(id)) return notFound();

  const client = await sessionClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return notFound();
  const { data, error } = await client.from("maintenance_requests").select("photo_path")
    .eq("id", id).maybeSingle();
  if (error) return new Response("Photo unavailable.", { status: 503, headers });
  if (!data) return notFound();

  const photo = await client.storage.from("request-photos").download(data.photo_path);
  if (!photo.data || photo.error) return new Response("Photo unavailable.", { status: 503, headers });
  return new Response(photo.data, { headers: {
    ...headers, "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff",
  } });
}
