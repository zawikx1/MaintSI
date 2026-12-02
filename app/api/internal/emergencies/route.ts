import { createHash, timingSafeEqual } from "node:crypto";
import { storageAdmin } from "@/lib/supabase";
import { sendNotification, type NotificationOutcome } from "@/lib/emergency/email";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Job = {
  alert_id: string; attempt_id: string; lease: string; send_key: string; channel: string; destination: string;
  request_id: string; building_name: string; room: string; description: string; submitted_at: string;
  trigger_reason: string; escalation_level: number;
};

async function processJob() {
  const db = storageAdmin({ fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(7000) }) });
  const claim = await db.rpc("claim_emergency_notification").maybeSingle<Job>();
  if (claim.error) throw new Error("Claim failed");
  const job = claim.data;
  if (!job) return "no_dispatch";

  let origin: URL | null = null;
  try {
    const url = new URL(process.env.MAINTSI_APP_URL ?? "");
    if (!url.username && !url.password && (url.protocol === "https:" ||
        (process.env.MAINTSI_NOTIFICATION_MODE === "sandbox" && url.origin === "http://localhost:3000"))) origin = url;
  } catch {
    // Invalid URLs are recorded as configuration failures.
  }

  let outcome: NotificationOutcome | { status: "cancelled"; code: string; id?: undefined } = { status: "configuration_failed", code: "invalid_app_url" };
  const current = await db.rpc("emergency_dispatch_is_current", { p_alert: job.alert_id, p_lease: job.lease });
  if (current.error) throw new Error("Dispatch check failed");
  if (!current.data) {
    outcome = { status: "cancelled", code: "dispatch_no_longer_current" };
  } else if (origin) {
    const includeDetails = process.env.MAINTSI_EMAIL_INCLUDE_DETAILS === "true";
    const text = [
      "MaintSI emergency alert",
      `Request reference: ${job.request_id}`,
      `Reason: ${job.trigger_reason}`,
      `Escalation level: ${job.escalation_level}`,
      `Submitted: ${new Date(job.submitted_at).toISOString()}`,
      ...(includeDetails ? [`Location: ${job.building_name}, room ${job.room}`, `Report: ${job.description}`] : []),
      `Sign in and acknowledge the emergency alert at ${new URL(`/gm/${job.request_id}#emergency-${job.alert_id}`, origin)}`,
    ].join("\n");
    const message = {
      channel: job.channel, destination: job.destination, key: job.send_key,
      subject: "MaintSI emergency alert", text,
    };
    let approved = false;
    if (process.env.MAINTSI_NOTIFICATION_MODE === "resend") {
      const payload = { ...message, from: process.env.MAINTSI_EMAIL_FROM ?? "", provider: "resend", adapter: "v1" };
      const payloadHash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
      const approval = await db.rpc("check_emergency_delivery_approval", {
        p_alert: job.alert_id, p_lease: job.lease, p_hash: payloadHash, p_payload: payload,
      });
      if (approval.error) throw new Error("Approval check failed");
      approved = approval.data === true;
    }
    outcome = await sendNotification(message, process.env, fetch, approved);
  }
  const saved = await db.rpc("finish_emergency_notification", {
    p_alert: job.alert_id, p_attempt: job.attempt_id, p_lease: job.lease,
    p_status: outcome.status, p_provider_id: outcome.id ?? null, p_failure: outcome.code ?? null,
  });
  if (saved.error || !saved.data) throw new Error("Outcome not recorded");
  return outcome.status;
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const hash = (value: string) => createHash("sha256").update(value).digest();
  if (!secret || !timingSafeEqual(hash(request.headers.get("authorization") ?? ""), hash(`Bearer ${secret}`))) {
    return new Response("Unauthorized", { status: 401 });
  }
  const results = await Promise.allSettled(Array.from({ length: 3 }, processJob));
  const jobs = results.map(result => result.status === "fulfilled" ? result.value : "worker_error");
  if (jobs.includes("worker_error")) console.error(JSON.stringify({event:"emergency_worker_error"}));
  return Response.json({ jobs }, { status: jobs.includes("worker_error") ? 503 : 200, headers: { "Cache-Control": "no-store" } });
}
