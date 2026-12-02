import { createHash, timingSafeEqual } from "node:crypto";
import { AssessmentError, configuration } from "@/lib/ai/assessment";
import { processAssessment } from "@/lib/ai/worker";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const hash = (value: string) => createHash("sha256").update(value).digest();
  if (!secret || !timingSafeEqual(hash(request.headers.get("authorization") ?? ""), hash(`Bearer ${secret}`))) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const config = configuration(process.env);
    const results = await Promise.allSettled(Array.from({ length: 3 }, () => processAssessment(config)));
    const jobs = results.map(result => result.status === "fulfilled" ? result.value : "worker_error");
    if (jobs.includes("worker_error")) console.error(JSON.stringify({event:"ai_worker_error"}));
    return Response.json({ jobs, fingerprint: config.fingerprint }, {
      status: jobs.includes("worker_error") ? 503 : 200, headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return Response.json({ error: error instanceof AssessmentError ? error.code : "worker_unavailable" }, {
      status: 503, headers: { "Cache-Control": "no-store" },
    });
  }
}
