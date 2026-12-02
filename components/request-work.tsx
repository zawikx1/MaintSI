import { Card } from "@/components/ui";
import { WorkAction } from "@/components/work-action";
import { VisitAction } from "@/components/visit-action";
import { campusTime } from "@/lib/format";
import type { sessionClient } from "@/lib/supabase";

const labels: Record<string,string> = { start:"Maintenance started",progress:"Progress update",internal:"GM-only note",
  resolve:"Maintenance marked resolved",confirm:"Student confirmed resolution",reopen:"Student reopened request",feedback:"Satisfaction feedback" };

export async function RequestWork({client,id,status,role,danger,location,student,priority}: {
  client: Awaited<ReturnType<typeof sessionClient>>; id:string; status:string; role:string; danger:boolean;
  location:string; student?:string|null; priority?:string|null;
}) {
  const [history,visits,alerts,notices] = await Promise.all([
    client.from("maintenance_work_events").select("*").eq("request_id",id).order("created_at").order("id"),
    client.from("maintenance_visits").select("starts_at,ends_at").eq("request_id",id).eq("state","Confirmed").maybeSingle(),
    role==="gm" ? client.from("emergency_alerts").select("acknowledged_at").eq("request_id",id).is("resolved_at",null).maybeSingle() : null,
    client.from("visit_notifications").select("id,message,created_at,read_at").eq("request_id",id)
      .not("work_event_id","is",null).order("created_at",{ascending:false}),
  ]);
  if (history.error || visits.error || alerts?.error || notices.error) return <Card><p role="alert">Maintenance progress could not be loaded.</p></Card>;
  const records = history.data ?? [];
  const lastResolution = records.findLast(e=>e.kind==="resolve");
  const response = records.filter(e=>e.resolution_id===lastResolution?.id);
  const emergency = danger || !!alerts?.data;
  const canStart = emergency ? !!alerts?.data?.acknowledged_at &&
    ["Submitted","Scheduled","Reopened","Awaiting Human Review","Awaiting Student Information"].includes(status) :
    status==="Scheduled" && !!visits.data;
  return <Card id="maintenance-work" className="mt-5">
    <h2 className="text-xl font-bold">Maintenance Progress</h2>
    <p className="mt-2 text-sm">{location} · {status}{priority && ` · ${priority}`}</p>
    {role!=="student" && <p className="mt-1 break-all text-xs text-muted">Request {id} · {student ?? "Student unavailable"}</p>}
    {visits.data && <p className="mt-1 text-sm text-muted">Confirmed visit · {campusTime(visits.data.starts_at)} – {campusTime(visits.data.ends_at)}</p>}
    {role==="gm" && <div className="mt-4 flex flex-wrap gap-2">
      {canStart && <WorkAction id={id} kind="start" label={emergency ? "Start Emergency Maintenance" : "Start Maintenance"} emergency={emergency} />}
      {status==="In Progress" && <>
        <WorkAction id={id} kind="progress" label="Add Progress Update" />
        <WorkAction id={id} kind="internal" label="Add Internal Note" />
        <WorkAction id={id} kind="resolve" label="Mark as Resolved" />
      </>}
    </div>}
    {lastResolution && status==="Resolved" && <section className="mt-4 rounded-lg bg-slate-50 p-4">
      <h3 className="font-semibold">Resolution Review</h3>
      <p className="mt-1 text-xs text-muted">{campusTime(lastResolution.created_at)}</p>
      <p className="mt-2 whitespace-pre-wrap break-words">{lastResolution.body}</p>
      {lastResolution.evidence && <p className="mt-1 whitespace-pre-wrap break-words text-sm">Completion evidence · {lastResolution.evidence}</p>}
      {lastResolution.photo_path && <a className="text-sm font-semibold text-burgundy underline" href={`/api/work-photos/${lastResolution.id}`}>View completion photo</a>}
      <p className="mt-2 text-sm">{response.some(e=>e.kind==="confirm") ? "Student confirmed" : "Awaiting student confirmation"}</p>
      {role==="student" && <div className="mt-3 flex flex-wrap gap-2">
        {!response.some(e=>e.kind==="confirm") && <WorkAction id={id} kind="confirm" resolution={lastResolution.id} label="Confirm Resolution" />}
        <WorkAction id={id} kind="reopen" resolution={lastResolution.id} label="Issue Not Resolved" />
        {!response.some(e=>e.kind==="feedback") && <WorkAction id={id} kind="feedback" resolution={lastResolution.id} label="Rate Maintenance" />}
      </div>}
    </section>}
    {!!notices.data?.length && <section className="mt-4">
      <h3 className="font-semibold">Maintenance notifications</h3>
      <ul className="mt-2 space-y-1 text-sm">{notices.data.map(n=><li key={n.id}>
        {n.message} · {campusTime(n.created_at)}{!n.read_at && " · Unread"}
      </li>)}</ul>
      {notices.data.some(n=>!n.read_at) && <div className="mt-2"><VisitAction id={id} action="read_work" label="Mark maintenance notifications as read" /></div>}
    </section>}
    <h3 className="mt-4 font-semibold">Maintenance timeline</h3>
    {records.length ? <ol className="mt-2 divide-y divide-line">{records.map(event=><li key={event.id} className="space-y-1 py-3 text-sm">
      <p className="font-semibold">{labels[event.kind]}{event.title && ` · ${event.title}`}</p>
      <p className="text-xs text-muted">{campusTime(event.created_at)} · {event.actor_role==="gm" ? "GM" : "Student"}</p>
      {role!=="student" && <p className="break-all text-xs text-muted">Actor {event.actor_id}</p>}
      <p className="whitespace-pre-wrap break-words">{event.body}</p>
      {event.evidence && <p className="whitespace-pre-wrap break-words">Completion evidence · {event.evidence}</p>}
      {event.rating && <p>Rating {event.rating}/5</p>}
      {event.photo_path && <a className="font-semibold text-burgundy underline" href={`/api/work-photos/${event.id}`}>View supporting photo</a>}
    </li>)}</ol> : <p className="mt-2 text-sm text-muted">No maintenance updates yet.</p>}
  </Card>;
}
