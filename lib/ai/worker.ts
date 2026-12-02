import "server-only";
import { storageAdmin } from "@/lib/supabase";
import { assess, AssessmentError, detectsReportedDanger, type AssessmentConfig, type Classification } from "./assessment";

type Claim = { request_id: string; lease_token: string; description: string; photo_path: string };

export async function processAssessment(config: AssessmentConfig) {
  const client = storageAdmin({ fetch: (input, init) =>
    fetch(input, { ...init, signal: AbortSignal.timeout(7_000) }),
  });
  const claim = await client.rpc("claim_maintenance_assessment").maybeSingle<Claim>();
  if (claim.error) throw new Error("claim_failed");
  const job = claim.data;
  if (!job) return "idle";

  const lease = { p_request: job.request_id, p_token: job.lease_token };
  if (detectsReportedDanger(job.description, config.dangerGroups)) {
    const danger = await client.rpc("record_maintenance_danger", lease);
    if (danger.error) throw new Error("danger_write_failed");
    if (!danger.data) return "lease_lost";
  }

  let classification: Classification | undefined;
  let providerDanger = false;
  let errorCode: string | null = null;
  try {
    const photo = await client.storage.from("request-photos").download(job.photo_path);
    if (photo.error || !photo.data) throw new AssessmentError("image_unavailable");
    classification = await assess(config, job.description, Buffer.from(await photo.data.arrayBuffer()));
  } catch (error) {
    providerDanger = error instanceof AssessmentError && error.possibleDanger;
    errorCode = error instanceof AssessmentError ? error.code : "image_unavailable";
  }

  const completion = await client.rpc("finish_maintenance_assessment", {
    ...lease,
    p_priority: classification?.priority ?? null,
    p_flag: classification?.emergency_flag ?? (providerDanger ? true : null),
    p_explanation: classification?.explanation ?? null,
    p_model: config.expectedModelVersion ?? config.model,
    p_prompt: config.promptVersion,
    p_fingerprint: config.fingerprint,
    p_automatic: config.automatic,
    p_error: errorCode,
  });
  if (completion.error) throw new Error("completion_failed");
  return completion.data ? errorCode ? "sent_for_review" : "completed" : "lease_lost";
}
