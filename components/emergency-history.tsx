import { Card } from "@/components/ui";
import { EmergencyActions } from "@/components/emergency-actions";
import { campusTime } from "@/lib/format";
import { notificationLabels } from "@/lib/emergency/labels";
import { sessionClient } from "@/lib/supabase";

export async function EmergencyHistory({ requestId, client }: { requestId: string; client: Awaited<ReturnType<typeof sessionClient>> }) {
  const [alerts, attempts, approvals, audit] = await Promise.all([
    client.from("emergency_alerts").select("*").eq("request_id", requestId).order("created_at", { ascending: false }),
    client.from("emergency_notification_attempts").select("*, emergency_alerts!inner(request_id)")
      .eq("emergency_alerts.request_id", requestId).order("attempted_at", { ascending: false }),
    client.from("emergency_delivery_approvals").select("*, emergency_alerts!inner(request_id)")
      .eq("emergency_alerts.request_id", requestId),
    client.from("emergency_audit").select("*, emergency_alerts!inner(request_id)")
      .eq("emergency_alerts.request_id", requestId).order("id", { ascending: false }),
  ]);
  if (alerts.error || attempts.error || audit.error || approvals.error) return <p role="alert" className="text-red-800">Emergency alert history unavailable.</p>;
  return alerts.data?.map(alert => <Card key={alert.id} id={`emergency-${alert.id}`} className="scroll-mt-4 border-red-200">
    <h2 className="text-xl font-bold text-red-900">Emergency alert · {alert.resolved_at ? "Resolved" : alert.acknowledged_at ? "Acknowledged" : "Unacknowledged"}</h2>
    <p className="mt-2 text-sm">{alert.trigger_reason} · {campusTime(alert.created_at)} · Escalation level {alert.escalation_level}</p>
    <p className="mt-1 text-sm">Trigger priority {alert.triggering_priority ?? "Unavailable"} · Emergency flag {alert.emergency_flag ? "Yes" : "No"}</p>
    <p className="mt-1 text-sm font-semibold">{notificationLabels[alert.notification_state]}</p>
    {alert.contact_label && <p className="text-sm">Assigned contact {alert.contact_label}</p>}
    {alert.acknowledged_at && <p className="break-all text-sm">Acknowledged {campusTime(alert.acknowledged_at)} · {alert.acknowledged_by}</p>}
    {alert.resolved_at ? <p className="break-words text-sm">Resolved {campusTime(alert.resolved_at)} · {alert.resolved_by} · {alert.resolution_reason}</p> :
      <EmergencyActions key={String(!!alert.acknowledged_at)} id={alert.id} acknowledged={!!alert.acknowledged_at} />}
    {approvals.data?.filter(draft => draft.alert_id===alert.id && !draft.approved_at && !alert.acknowledged_at && !alert.resolved_at)
      .map(draft => <section key={draft.send_key} className="mt-4 rounded-lg border border-amber-200 p-3">
        <h3 className="font-semibold">External email approval</h3>
        <p className="text-sm">Recipient {String(draft.payload?.destination ?? "")}</p>
        <p className="text-sm">Sender {String(draft.payload?.from ?? "")}</p>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm">{String(draft.payload?.text ?? "")}</p>
        <form method="post" action={`/api/gm/emergencies/${draft.send_key}/approve`} className="mt-3 space-y-2">
          <label>Authorization reason<textarea name="reason" required maxLength={1000} rows={2} /></label>
          <button className="rounded-lg bg-navy px-3 py-2 text-sm font-semibold text-white">Approve this email</button>
        </form>
      </section>)}
    <h3 className="mt-4 font-semibold">Notification attempts</h3>
    <ul className="text-sm">{attempts.data?.filter(entry => entry.alert_id === alert.id).map(entry => <li className="break-words py-1" key={entry.id}>
      {campusTime(entry.attempted_at)} · {entry.channel} · {entry.status} · Level {entry.escalation_level}
      {entry.failure_reason && ` · ${entry.failure_reason}`}{entry.provider_message_id && ` · Provider ID ${entry.provider_message_id}`}
    </li>)}</ul>
    {!attempts.data?.some(entry => entry.alert_id === alert.id) && <p className="text-sm text-muted">No attempts recorded.</p>}
    <h3 className="mt-4 font-semibold">Alert audit</h3>
    <ul className="text-sm">{audit.data?.filter(entry => entry.alert_id === alert.id).map(entry => <li className="break-words py-1" key={entry.id}>
      {campusTime(entry.occurred_at)} · {entry.event} · {entry.actor_id ?? "System"}
      {entry.metadata?.code && ` · ${entry.metadata.code}`}{entry.metadata?.level !== undefined && ` · Level ${entry.metadata.level}`}
    </li>)}</ul>
  </Card>);
}
