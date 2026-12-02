import { isSameOrigin, sessionClient } from "@/lib/supabase";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const form = await request.formData();
  const client = await sessionClient();
  if (form.get("action") === "logout") {
    const { error } = await client.auth.signOut({ scope: "local" });
    return new Response(null, { status: 303, headers: { Location: error ? "/?auth=logout" : "/" } });
  }
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const { error } = await client.auth.signInWithPassword({ email, password });
  return new Response(null, {
    status: 303,
    headers: { Location: error ? "/?auth=invalid" : "/" },
  });
}
