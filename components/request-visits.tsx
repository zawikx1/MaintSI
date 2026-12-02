import type { sessionClient } from "@/lib/supabase";
import type { Priority } from "@/lib/requests";
import { campusTime } from "@/lib/format";
import { Card } from "@/components/ui";
import { VisitAction } from "@/components/visit-action";

const activeStates = ["Pending Confirmation","Confirmed","Change Requested"];
const events: Record<string,string> = { propose:"Visit proposed",reschedule:"Visit rescheduled",
  confirm:"Student confirmed · Request scheduled",change:"Student requested a different time",cancel:"Visit cancelled" };

export async function RequestVisits({ client,id,role,status,state,priority,danger,location,availability,student }: {
  client: Awaited<ReturnType<typeof sessionClient>>; id: string; role: "gm"|"student"|"reviewer";
  status: string; state: string; priority: Priority | null | undefined; danger: boolean; location: string; availability: string; student?: string | null;
}) {
  const [visits,history,notices,alerts] = await Promise.all([
    client.from("maintenance_visits").select("*").eq("request_id",id).order("created_at",{ascending:false}).order("id"),
    client.from("visit_events").select("*").eq("request_id",id).order("created_at").order("id"),
    client.from("visit_notifications").select("*").is("work_event_id",null).eq("request_id",id).order("created_at",{ascending:false}),
    role==="gm" ? client.from("emergency_alerts").select("id",{count:"exact",head:true}).eq("request_id",id).is("resolved_at",null) :
      client.rpc("student_emergency_state",{p_request:id}).maybeSingle<{resolved:boolean}>(),
  ]);
  if (visits.error || history.error || notices.error) return <Card><p role="alert">Visit details could not be loaded.</p></Card>;
  const active = visits.data?.find(v=>activeStates.includes(v.state));
  const openAlert = role==="gm" ? !!alerts.count : !!alerts.data && !("length" in alerts.data) && "resolved" in alerts.data && !alerts.data.resolved;
  const eligible = ["Submitted","Reopened","Scheduled"].includes(status) && state==="assessed" &&
    (priority==="High" || priority==="Normal") && !danger && !openAlert && !alerts.error;
  return <Card id="visits" className="mt-5">
    <h2 className="text-xl font-bold">{active?.state==="Pending Confirmation" ? "Proposed Maintenance Visit" : "Maintenance visits"}</h2>
    <p className="mt-2 text-sm text-muted">{location} · Campus time</p>
    {role==="gm" && <p className="mt-1 break-words text-sm">Student availability · {availability}</p>}
    {active && <div className="mt-4 rounded-xl bg-slate-50 p-4">
      <p className="text-lg font-semibold">{campusTime(active.starts_at)} – {campusTime(active.ends_at)}</p>
      <p className="text-sm">{active.state} · Proposed {campusTime(active.created_at)}</p>
      {active.message && <p className="mt-2 whitespace-pre-wrap break-words text-sm">{active.message}</p>}
      {active.confirmed_at && <p className="text-sm">Confirmed {campusTime(active.confirmed_at)}</p>}
    </div>}
    {!active && <p className="mt-3 text-sm text-muted">No active visit.</p>}
    {!eligible && role==="gm" && <p className="mt-2 text-sm text-muted">Routine scheduling requires an assessed High or Normal request without possible danger or an open emergency alert.</p>}
    <div className="mt-4 flex flex-wrap gap-2">
      {role==="gm" && eligible && <VisitAction id={id} visit={active?.id} action={active ? "reschedule" : "propose"} label={active ? "Reschedule" : "Propose Visit"} summary={[
        `Request ${id}`, `Student ${student ?? "Unavailable"}`, location, `${priority} · ${status}`,
        `Availability · ${availability}`,
        ...(active ? [`Current window · ${campusTime(active.starts_at)} – ${campusTime(active.ends_at)}`] : []),
      ]} />}
      {role==="gm" && active && <VisitAction id={id} visit={active.id} action="cancel" label="Cancel Visit" />}
      {role==="student" && active?.state==="Pending Confirmation" && <>
        {eligible && Date.parse(active.starts_at)>Date.now() && <VisitAction id={id} visit={active.id} action="confirm" label="Confirm Visit" />}
        <VisitAction id={id} visit={active.id} action="change" label="Request Different Time" />
      </>}
    </div>
    {!!notices.data?.length && <div className="mt-4">
      <h3 className="font-semibold">Visit notifications</h3>
      <ul className="text-sm">{notices.data.map(n=><li key={n.id}>{n.message} · {campusTime(n.created_at)}{!n.read_at && " · Unread"}</li>)}</ul>
      {notices.data.some(n=>!n.read_at) && <div className="mt-2"><VisitAction id={id} action="read" label="Mark visit notifications as read" /></div>}
    </div>}
    {!!history.data?.length && <div className="mt-4">
      <h3 className="font-semibold">Visit history</h3>
      <ol className="divide-y divide-line text-sm">{history.data.map(e=>{
        const visit=visits.data?.find(v=>v.id===e.visit_id);
        return <li className="py-2" key={e.id}>
          <p>{events[e.kind]} · {campusTime(e.created_at)}</p>
          {visit && <p className="text-muted">{campusTime(visit.starts_at)} – {campusTime(visit.ends_at)} · {visit.state}</p>}
          {role!=="student" && <p className="break-all text-xs text-muted">Actor {e.actor_id}</p>}
          {e.response && <p className="whitespace-pre-wrap break-words">{e.response}</p>}
        </li>;
      })}</ol>
    </div>}
  </Card>;
}
