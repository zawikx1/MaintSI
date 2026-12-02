import {AlertAcknowledge} from "./alert-acknowledge";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Button, Card } from "@/components/ui";
import { campusTime } from "@/lib/format";
import { notificationLabels } from "@/lib/emergency/labels";
import { sessionClient } from "@/lib/supabase";

export async function EmergencyDashboard({ client, params }: {
  client: Awaited<ReturnType<typeof sessionClient>>;
  params: Record<string, string | string[] | undefined>;
}) {
  const read = (key: string) => typeof params[key] === "string" ? params[key] : "";
  const state = read("alertState");
  const building = read("alertBuilding");
  const date = read("alertDate");
  const level = read("alertLevel");
  const start = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  const page = Math.min(10000, Math.max(1, Number.parseInt(read("alertPage"), 10) || 1));
  const limit = 20;

  let alerts = client.from("emergency_alerts").select(
    "id, request_id, created_at, acknowledged_at, resolved_at, escalation_level, contact_label, trigger_reason, notification_state, maintenance_requests!inner(building_slot, building_name, room, description)",
    { count: "exact" },
  );
  if (state === "active") alerts = alerts.is("resolved_at", null);
  if (state === "unacknowledged") alerts = alerts.is("resolved_at", null).is("acknowledged_at", null);
  if (state === "acknowledged") alerts = alerts.not("acknowledged_at", "is", null);
  if (state === "resolved") alerts = alerts.not("resolved_at", "is", null);
  if (state === "escalated") alerts = alerts.gt("escalation_level", 0);
  if (building === "1" || building === "2") alerts = alerts.eq("maintenance_requests.building_slot", Number(building));
  if (/^\d{1,8}$/.test(level)) alerts = alerts.eq("escalation_level", Number(level));
  if (start && Number.isFinite(start.getTime())) {
    const end = new Date(start.getTime() + 86400000);
    alerts = alerts.gte("created_at", start.toISOString()).lt("created_at", end.toISOString());
  }

  const [results, active, buildings] = await Promise.all([
    alerts.order("resolved_at", { ascending: false, nullsFirst: true })
      .order("created_at", { ascending: false }).order("id").range((page - 1) * limit, page * limit - 1),
    client.from("emergency_alerts").select("id", { head: true, count: "exact" }).is("resolved_at", null),
    client.from("pilot_buildings").select("slot, name").order("slot"),
  ]);
  function pageHref(nextPage: number) {
    const query = new URLSearchParams();
    for (const key of ["alertState", "alertBuilding", "alertDate", "alertLevel"]) {
      const value = read(key);
      if (value) query.set(key, value);
    }
    query.set("alertPage", String(nextPage));
    return `/gm/emergencies?${query}`;
  }

  return <Card id="emergency-alerts" className="mt-5 scroll-mt-4 border-red-200">
    <h2 className="flex items-center gap-2 text-xl font-bold text-red-900"><TriangleAlert size={22} aria-hidden /> Emergency alerts</h2>
    {!active.error && !!active.count && <p role="status" className="mt-3 rounded-lg bg-red-50 p-3 font-semibold text-red-900">
      {active.count} unresolved emergency {active.count === 1 ? "alert" : "alerts"}
    </p>}
    {(active.error || buildings.error) && <p role="alert" className="mt-3 text-sm text-red-800">Some emergency overview data could not be loaded.</p>}
    <form action="/gm/emergencies" className="mt-4 grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <label>Alert state<select name="alertState" defaultValue={state}>
        <option value="">All states</option><option value="active">Active</option>
        <option value="unacknowledged">Unacknowledged</option><option value="acknowledged">Acknowledged</option>
        <option value="escalated">Escalated</option><option value="resolved">Resolved</option>
      </select></label>
      <label>Building<select name="alertBuilding" defaultValue={building}><option value="">All buildings</option>
        {buildings.data?.map(item => <option key={item.slot} value={item.slot}>{item.name}</option>)}
      </select></label>
      <label>Date (UTC)<input type="date" name="alertDate" defaultValue={date} /></label>
      <label>Escalation level<input type="number" min="0" max="99999999" name="alertLevel" defaultValue={level} /></label>
      <Button>Filter alerts</Button>
    </form>
    {results.error ? <p role="alert" className="mt-4 text-red-800">Emergency alerts could not be loaded.</p> :
      !results.data?.length ? <p className="mt-4 text-sm text-muted">No alerts on this page.</p> : <div className="mt-4 grid gap-4 md:grid-cols-2">
      {results.data.map(alert=>{
        const request=Array.isArray(alert.maintenance_requests)?alert.maintenance_requests[0]:alert.maintenance_requests;
        const age=Math.max(0,Math.floor((Date.now()-Date.parse(alert.created_at))/60000));
        return <article key={alert.id} className={`task-card ${!alert.resolved_at?"border-red-200 bg-red-50/40":""}`}>
          <div className="flex flex-wrap justify-between gap-2"><p className="text-xs font-bold text-red-900">{alert.resolved_at?"Resolved":alert.acknowledged_at?"Acknowledged":"Acknowledgment needed"}</p><p className="text-xs text-muted">{age<1?"< 1 minute":`${age} min`} since alert</p></div>
          <h3 className="mt-2 font-bold">{request?.description?.slice(0,110)??"Safety alert"}</h3>
          <p className="mt-1 text-sm">{request?.building_name} · Room {request?.room}</p>
          <dl className="my-4 grid gap-2 text-sm"><div><dt className="font-semibold">Trigger</dt><dd>{alert.trigger_reason}</dd></div><div><dt className="font-semibold">Notification</dt><dd>{notificationLabels[alert.notification_state]}</dd></div><div><dt className="font-semibold">Escalation {alert.escalation_level}</dt><dd>{alert.contact_label??"No contact configured"} · {campusTime(alert.created_at)}</dd></div></dl>
          {!alert.resolved_at&&!alert.acknowledged_at&&<AlertAcknowledge id={alert.id}/>}
          <Link href={`/gm/${alert.request_id}/safety#emergency-${alert.id}`} className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-burgundy underline">Open safety history & approvals →</Link>
        </article>;
      })}
    </div>}
    {!results.error && (page > 1 || (results.count ?? 0) > page * limit) &&
      <nav aria-label="Emergency alert pages" className="mt-4 flex gap-4 text-sm font-semibold text-burgundy">
        {page > 1 && <Link href={pageHref(page - 1)}>Previous alerts</Link>}
        {(results.count ?? 0) > page * limit && <Link href={pageHref(page + 1)}>Next alerts</Link>}
      </nav>}
  </Card>;
}
