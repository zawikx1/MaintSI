import { StaffHeading, StaffConnections } from "@/components/staff-shell";
import Link from "next/link";
import { AssessmentRefresh } from "@/components/assessment-refresh";
import { Button, Card } from "@/components/ui";
import { campusTime } from "@/lib/format";
import { requireStaff } from "@/lib/staff";
import { priorities } from "@/lib/requests";

const states = ["Pending Confirmation","Confirmed","Change Requested","Superseded","Cancelled"];
const clock = new Intl.DateTimeFormat("en-GB", { hour:"2-digit",minute:"2-digit",timeZone:"Africa/Casablanca" });
const dateFormat = new Intl.DateTimeFormat("en-CA", { year:"numeric",month:"2-digit",day:"2-digit",timeZone:"Africa/Casablanca" });

export default async function VisitsPage({searchParams}: {searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const {client,role} = await requireStaff();
  const params = await searchParams;
  const get = (key:string) => typeof params[key]==="string" ? params[key] : "";
  const calendar = get("view")==="calendar";
  const now = new Date().toISOString();
  const date = get("date");
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date+"T00:00:00Z") : null;
  const validDate = parsed && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10)===date ? date : "";
  const day = validDate || dateFormat.format(new Date());
  const page = Math.max(1,Math.min(10000,Number.parseInt(get("page"),10)||1));
  const size = 25;
  const count = () => client.from("gm_visit_schedule").select("id",{head:true,count:"exact"});
  let query = client.from("gm_visit_schedule").select("*",{count:"exact"});
  const state = get("state"), building = get("building"), priority = get("priority");
  const period = ["upcoming", "past"].includes(get("period")) ? get("period") : "";
  if (period === "upcoming") query = query.gte("ends_at", now);
  if (period === "past") query = query.lt("ends_at", now);
  if (calendar) query = query.in("state",["Confirmed","Pending Confirmation"]);
  if (states.includes(state)) query = query.eq("state",state);
  if (["1","2"].includes(building)) query = query.eq("building_slot",Number(building));
  if (priorities.some(item=>item===priority)) query = query.eq("priority",priority);
  if (calendar || validDate) query = query.eq("campus_date",day);
  const q = get("q").trim().slice(0,100).replace(/[^\p{L}\p{N}@._ -]/gu,"");
  if (q) query = /^[0-9a-f-]{36}$/i.test(q) ? query.eq("request_id",q) :
    query.or(`student_email.ilike.*${q}*,building_name.ilike.*${q}*,room.ilike.*${q}*`);
  const [result,buildings,notices,pending,confirmed,changed,upcoming,past] = await Promise.all([
    query.order("starts_at").order("id").range((page-1)*size,page*size-1),
    client.from("pilot_buildings").select("slot,name").order("slot"),
    client.from("visit_notifications").select("id,request_id,message,created_at").is("work_event_id",null).is("read_at",null).order("created_at",{ascending:false}).limit(10),
    count().eq("state","Pending Confirmation"),count().eq("state","Confirmed"),count().eq("state","Change Requested"),
    count().eq("state","Confirmed").gte("ends_at",now),count().eq("state","Confirmed").lt("ends_at",now),
  ]);
  const href = (updates:Record<string,string>) => {
    const query = new URLSearchParams();
    for (const key of ["view","q","date","building","state","priority","period"]) if (get(key)) query.set(key,get(key));
    for (const [key,value] of Object.entries(updates)) value ? query.set(key,value) : query.delete(key);
    return `/gm/visits?${query}`;
  };
  const shift = (delta:number) => {
    const selected = new Date(day+"T00:00:00Z");
    selected.setUTCDate(selected.getUTCDate()+delta);
    return selected.toISOString().slice(0,10);
  };

  return <>
    <AssessmentRefresh />
    <StaffHeading title="Visit scheduling" description="Plan visit windows, respond to change requests and track student confirmations." />
    <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
      {(["Awaiting student confirmation","Confirmed visits","Change requests","Upcoming visits","Past scheduled visits"]).map((label,index)=>{
        const metric=[pending,confirmed,changed,upcoming,past][index];
        return <div className="rounded-xl border border-line bg-white p-3" key={label}><dt>{label}</dt><dd className="font-semibold">{metric.error ? "Unavailable" : metric.count}</dd></div>;
      })}
    </dl>
    {!!notices.data?.length && <Card className="mt-4">
      <h2 className="font-semibold">Unread visit notifications</h2>
      <ul className="mt-2 space-y-2 text-sm">{notices.data.map(n=><li key={n.id}>
        <Link href={`/gm/${n.request_id}/visits`} className="text-burgundy underline">{n.message}</Link> · {campusTime(n.created_at)}
      </li>)}</ul>
    </Card>}
    {notices.error && <p role="alert" className="mt-3 text-red-800">Visit notifications unavailable.</p>}
    <nav aria-label="Scheduling views" className="mt-5 flex gap-4 text-sm font-semibold">
      <Link aria-current={!calendar ? "page" : undefined} href={href({view:"",state:""})} className="text-burgundy underline">List view</Link>
      <Link aria-current={calendar ? "page" : undefined} href={href({view:"calendar",state:""})} className="text-burgundy underline">Calendar view</Link>
    </nav>
    <Card className="mt-4">
      <form action="/gm/visits" className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-6">
        {calendar && <input type="hidden" name="view" value="calendar" />}
        <label>Search<input name="q" defaultValue={get("q")} placeholder="Student, residence, room or request ID" /></label>
        <label>Building<select name="building" defaultValue={building}><option value="">All buildings</option>
          {buildings.data?.map(b=><option key={b.slot} value={b.slot}>{b.name}</option>)}</select></label>
        <label>Campus date<input name="date" type="date" defaultValue={calendar ? day : validDate} /></label>
        <label>Priority<select name="priority" defaultValue={priority}><option value="">All priorities</option>
          {priorities.map(item=><option key={item}>{item}</option>)}</select></label>
        <label>Confirmation state<select name="state" defaultValue={state}><option value="">All states</option>
          {(calendar ? states.slice(0,2) : states).map(item=><option key={item}>{item}</option>)}</select></label>
        <label>Time range<select name="period" defaultValue={period}><option value="">All visit times</option><option value="upcoming">Upcoming</option><option value="past">Past</option></select></label>
        <Button>Apply filters</Button>
      </form>
      {buildings.error && <p role="alert" className="mt-3 text-sm text-red-800">Building filters unavailable.</p>}
    </Card>
    <Card className="mt-4">
      {calendar && <nav aria-label="Calendar date" className="mb-4 flex flex-wrap items-center gap-4 text-sm">
        <Link className="font-semibold text-burgundy underline" href={href({date:shift(-1)})}>Previous day</Link>
        <strong>{day} · Africa/Casablanca</strong>
        <Link className="font-semibold text-burgundy underline" href={href({date:shift(1)})}>Next day</Link>
      </nav>}
      {result.error ? <p role="alert" className="text-red-800">Schedule could not be loaded.</p> : calendar ?
        <div className="grid gap-4 lg:grid-cols-2">{["Confirmed","Pending Confirmation"].map(group=>{
          const rows = result.data?.filter(row=>row.state===group) ?? [];
          return <section key={group} className="rounded-lg border border-line p-3"><h2 className="font-semibold">{group}</h2>
            {rows.length ? <ul className="mt-2 space-y-2">{rows.map(row=><li key={row.id} className="rounded-lg bg-slate-50 p-3 text-sm">
              <Link href={`/gm/${row.request_id}/visits`} className="font-semibold text-burgundy underline">{clock.format(new Date(row.starts_at))}–{clock.format(new Date(row.ends_at))} · {row.building_name}, Room {row.room}</Link>
            </li>)}</ul> : <p className="mt-2 text-sm text-muted">No visits in this group.</p>}
          </section>;
        })}</div> : !result.data?.length ? <p>No visits match these filters.</p> :
        <div tabIndex={0} role="region" aria-label="Visit schedule" className="overflow-x-auto">
          <table className="responsive-table w-full min-w-[52rem] text-left text-sm">
            <thead className="bg-slate-100"><tr>{["Request","Student","Building","Room","Priority","Campus date","Window","Confirmation state","Actions"].map(item=><th scope="col" className="p-3" key={item}>{item}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">{result.data.map(row=><tr key={row.id}>
              <td data-label="Request" className="p-3">{row.request_id.slice(0,8)}</td><td data-label="Student" className="p-3">{row.student_email ?? "Unavailable"}</td>
              <td data-label="Building" className="p-3">{row.building_name}</td><td data-label="Room" className="p-3">{row.room}</td><td data-label="Priority" className="p-3">{row.priority ?? "Pending assessment"}</td>
              <td data-label="Campus date" className="p-3">{row.campus_date}</td><td data-label="Window" className="p-3">{clock.format(new Date(row.starts_at))}–{clock.format(new Date(row.ends_at))}</td>
              <td data-label="Confirmation state" className="p-3">{row.state}</td><td data-label="Actions" className="p-3"><Link href={`/gm/${row.request_id}/visits`} className="font-semibold text-burgundy underline">Open</Link></td>
            </tr>)}</tbody>
          </table>
        </div>}
      <nav aria-label="Visit pages" className="mt-3 flex gap-4 text-sm font-semibold text-burgundy">
        {page>1 && <Link href={href({page:String(page-1)})}>Previous page</Link>}
        {(result.count ?? 0)>page*size && <Link href={href({page:String(page+1)})}>Next page</Link>}
      </nav>
    </Card>
    <StaffConnections current="/gm/visits" gm={role === "gm"} />
  </>;
}
