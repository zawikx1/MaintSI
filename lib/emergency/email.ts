export type NotificationOutcome = { status: "accepted" | "sandbox" | "failed" | "configuration_failed"; id?: string; code?: string };
export type Notification = { channel: string; destination: string; subject: string; text: string; key: string };

export async function sendNotification(message: Notification, env: NodeJS.ProcessEnv, fetcher = fetch, humanApproved = false): Promise<NotificationOutcome> {
  if (message.channel !== "email") return { status: "configuration_failed", code: "unsupported_channel" };
  if (env.MAINTSI_NOTIFICATION_MODE === "sandbox") return { status: "sandbox" };
  if (env.MAINTSI_NOTIFICATION_MODE !== "resend" || !env.RESEND_API_KEY || !env.MAINTSI_EMAIL_FROM) {
    return { status: "configuration_failed", code: "provider_not_configured" };
  }
  if (!humanApproved) return { status: "configuration_failed", code: "human_approval_required" };
  try {
    const result = await fetcher("https://api.resend.com/emails", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json", "Idempotency-Key": `maintsi-emergency/${message.key}`,
      },
      body: JSON.stringify({ from: env.MAINTSI_EMAIL_FROM, to: [message.destination], subject: message.subject, text: message.text }),
    });
    if (!result.ok) return { status: "failed", code: `provider_http_${result.status}` };
    const data = await result.json();
    return typeof data?.id === "string" && data.id.trim() ?
      { status: "accepted", id: data.id } : { status: "failed", code: "provider_receipt_missing" };
  } catch {
    return { status: "failed", code: "provider_outcome_unknown" };
  }
}
