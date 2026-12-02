import { createHash, timingSafeEqual } from "node:crypto";
import { storageAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const hash = (value: string) => createHash("sha256").update(value).digest();
  if (!secret || !timingSafeEqual(hash(request.headers.get("authorization") ?? ""), hash(`Bearer ${secret}`))) {
    return new Response("Unauthorized", { status: 401 });
  }
  const { data, error } = await storageAdmin().rpc("create_overdue_visit_notices");
  if (error) console.error(JSON.stringify({event:"visit_reminder_worker_error",code:error.code}));
  return Response.json(error ? { error: "visit_reminders_unavailable" } : { created: data },
    { status: error ? 503 : 200, headers: { "Cache-Control": "no-store" } });
}
