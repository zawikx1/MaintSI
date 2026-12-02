import { StaffHeading, StaffConnections } from "@/components/staff-shell";
import Link from "next/link";
import { AssessmentRefresh } from "@/components/assessment-refresh";
import { Button, Card } from "@/components/ui";
import { campusTime } from "@/lib/format";
import { priorities, statuses } from "@/lib/requests";
import { requireStaff } from "@/lib/staff";

const metrics = [
  ["in_progress","In progress"],["resolved","Resolved requests"],["reopened","Reopened requests"],
  ["awaiting_confirmation","Awaiting student confirmation"],["average_rating","Average satisfaction"],["responses","Feedback responses"],
] as const;
type Metrics = Record<(typeof metrics)[number][0],number|null>;

export default async function Resolutions({searchParams}: {searchParams:Promise<Record<string,string | string[] | undefined>>}) {
  const {client,role} = await requireStaff();
  const params = await searchParams;
  const value = (key:string) => typeof params[key]==="string" ? params[key] : "";
  const building=value("building"), priority=value("priority"), status=value("status"), date=value("date"),
    rating=value("rating"), reopened=value("reopened");
  const page = Math.max(1,Math.min(10000,Number.parseInt(value("page"),10)||1));
  const size=25;
  const parsed=/^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date+"T00:00:00Z") : null;
  const validDate=parsed && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10)===date;
  let history=client.from("gm_resolution_history").select("*",{count:"exact"});
  if (["1","2"].includes(building)) history=history.eq("building_slot",Number(building));
  if (priorities.some(item=>item===priority)) history=history.eq("priority",priority);
  if (statuses.some(item=>item===status)) history=history.eq("status",status);
  if (validDate) history=history.eq("campus_date",date);
  if (/^[1-5]$/.test(rating)) history=history.eq("rating",Number(rating));
  if (reopened==="yes") history=history.not("reopened_at","is",null);
  if (reopened==="no") history=history.is("reopened_at",null);
  const [result, stats, buildings, notices] = await Promise.all([
    history.order("resolved_at",{ascending:false}).order("resolution_id").range((page-1)*size,page*size-1),
    client.rpc("gm_work_metrics").single<Metrics>(),
    client.from("pilot_buildings").select("slot,name").order("slot"),
    client.from("visit_notifications").select("id,request_id,message,created_at").not("work_event_id","is",null)
      .is("read_at",null).order("created_at",{ascending:false}).limit(10),
  ]);
  const href = (next:number) => {
    const query=new URLSearchParams();
    for (const key of ["building","priority","status","date","rating","reopened"]) if (value(key)) query.set(key,value(key));
    query.set("page",String(next));
    return `/gm/resolutions?${query}`;
  };

  return <>
    <AssessmentRefresh />
    <StaffHeading title="Resolution management" description="Completed repairs, student confirmations, reopened issues and satisfaction feedback." />
    {stats.error || !stats.data ? <p role="alert" className="mt-4 text-red-800">Resolution statistics could not be loaded.</p> :
      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-6">{metrics.map(([key,label])=>
        <div key={key} className="rounded-xl border border-line bg-white p-3">
          <dt>{label}</dt><dd className="font-bold">{key==="average_rating" ?
            stats.data[key]===null ? "No ratings yet" : `${stats.data[key]}/5` : stats.data[key]}</dd>
          {key==="average_rating" && (stats.data.responses ?? 0)<30 && <p className="text-xs text-muted">Indicative · Fewer than 30 responses</p>}
        </div>)}</dl>}
    {notices.error && <p role="alert" className="mt-3 text-sm text-red-800">Maintenance notifications unavailable.</p>}
    {!!notices.data?.length && <Card className="mt-4"><h2 className="font-semibold">Unread maintenance notifications</h2>
      <ul className="mt-2 space-y-2 text-sm">{notices.data.map(n=><li key={n.id}>
        <Link href={`/gm/${n.request_id}/progress`} className="text-burgundy underline">{n.message}</Link> · {campusTime(n.created_at)}
      </li>)}</ul>
    </Card>}
    <Card className="mt-4">
      <form action="/gm/resolutions" className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label>Building<select name="building" defaultValue={building}><option value="">All buildings</option>
          {buildings.data?.map(item=><option key={item.slot} value={item.slot}>{item.name}</option>)}</select></label>
        <label>Current priority<select name="priority" defaultValue={priority}><option value="">All priorities</option>
          {priorities.map(item=><option key={item}>{item}</option>)}</select></label>
        <label>Current request status<select name="status" defaultValue={status}><option value="">All statuses</option>
          {statuses.map(item=><option key={item}>{item}</option>)}</select></label>
        <label>Resolution date<input name="date" type="date" defaultValue={validDate ? date : ""} /></label>
        <label>Feedback rating<select name="rating" defaultValue={rating}><option value="">All ratings</option>
          {[1,2,3,4,5].map(item=><option key={item} value={item}>{item}/5</option>)}</select></label>
        <label>Reopened after repair<select name="reopened" defaultValue={reopened}><option value="">All repairs</option>
          <option value="yes">Reopened</option><option value="no">No reopening</option></select></label>
        <Button>Apply filters</Button>
      </form>
    </Card>
    <Card className="mt-4">
      <h2 className="font-semibold">Resolution history</h2>
      {result.error ? <p role="alert" className="mt-3 text-red-800">Resolution history could not be loaded.</p> :
        !result.data?.length ? <p className="mt-3 text-sm text-muted">No resolutions match these filters.</p> :
        <div tabIndex={0} role="region" aria-label="Resolution history" className="mt-3 overflow-x-auto">
          <table className="responsive-table w-full min-w-[50rem] text-left text-sm">
            <thead className="bg-slate-100"><tr>{["Request","Building","Room","Status","Resolved","Student response","Rating","Actions"].map(item=>
              <th scope="col" key={item} className="p-3">{item}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">{result.data.map(row=><tr key={row.resolution_id}>
              <td data-label="Request" className="p-3">{row.request_id.slice(0,8)}</td><td data-label="Building" className="p-3">{row.building_name}</td><td data-label="Room" className="p-3">{row.room}</td>
              <td data-label="Status" className="p-3">{row.status}</td><td data-label="Resolved" className="p-3">{campusTime(row.resolved_at)}</td>
              <td data-label="Student response" className="p-3">{row.reopened_at ? "Reopened" : row.confirmed_at ? "Confirmed" : "Awaiting confirmation"}</td>
              <td data-label="Rating" className="p-3">{row.rating ? `${row.rating}/5` : "—"}</td>
              <td data-label="Actions" className="p-3"><Link className="text-burgundy underline" href={`/gm/${row.request_id}/progress`}>Open</Link></td>
            </tr>)}</tbody>
          </table>
        </div>}
      <nav aria-label="Resolution pages" className="mt-3 flex gap-4 text-sm text-burgundy">
        {page>1 && <Link href={href(page-1)}>Previous</Link>}
        {(result.count ?? 0)>page*size && <Link href={href(page+1)}>Next</Link>}
      </nav>
    </Card>
    <StaffConnections current="/gm/resolutions" gm={role === "gm"} />
  </>;
}
