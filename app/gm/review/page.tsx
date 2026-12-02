import { StaffHeading, StaffConnections } from "@/components/staff-shell";
import Link from "next/link";
import { requireStaff } from "@/lib/staff";
import { Button, Card } from "@/components/ui";
import { campusTime } from "@/lib/format";
import { priorities, type Priority } from "@/lib/requests";
import { PriorityBadge } from "@/components/priority-badge";
import { AssessmentRefresh } from "@/components/assessment-refresh";

const reasons: Record<string,string> = {
  failure:"AI failure", uncertain:"Needs Review", student_report:"Student report", gm_report:"GM report",
  question:"Awaiting clarification", answer:"Clarification returned", reassess:"Reassessment", evaluation:"Human verification",
};
const metrics = [
  ["awaiting","Awaiting review"],["failures","AI failures"],["uncertain","Needs Review"],["student_reports","Student reports"],
  ["gm_reports","GM reports"],["clarification","Awaiting clarification"],["returned","Clarification returned"],["overdue","Overdue"],
] as const;

export default async function ReviewQueue({ searchParams }: { searchParams: Promise<Record<string,string | string[] | undefined>> }) {
  const { client, role } = await requireStaff();
  const params = await searchParams;
  const value = (key: string) => typeof params[key] === "string" ? params[key] : "";
  const page = Math.min(10000,Math.max(1,Number.parseInt(value("page"),10)||1));
  const size = 25;
  const minutes = Number(process.env.MAINTSI_REVIEW_OVERDUE_MINUTES);
  const cutoff = minutes > 0 && minutes <= 525600 ? new Date(Date.now()-minutes*60000).toISOString() : null;
  let query = client.from("gm_review_queue").select("*",{count:"exact"});
  const reason = value("reason"), priority = value("priority"), building = value("building"), state = value("state"), danger = value("danger");
  if (Object.hasOwn(reasons, reason)) query = query.eq("reason",reason);
  if (priorities.some(item => item===priority)) query = query.eq("ai_priority",priority);
  if (priority==="pending") query = query.is("ai_priority",null);
  if (["1","2"].includes(building)) query = query.eq("building_slot",Number(building));
  if (["Awaiting Student Information","Awaiting Human Review"].includes(state)) query = query.eq("status",state);
  if (danger==="true" || danger==="false") query = query.eq("possible_danger",danger==="true");
  const date = value("date");
  const start = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date+"T00:00:00Z") : NaN;
  if (Number.isFinite(start)) query = query.gte("submitted_at",new Date(start).toISOString())
    .lt("submitted_at",new Date(start+86400000).toISOString());
  const search = value("q").trim().slice(0,100).replace(/[^\p{L}\p{N}@._ -]/gu,"");
  if (search) query = query.or(`student_email.ilike.*${search}*,description.ilike.*${search}*,room.ilike.*${search}*`);
  query = query.order("possible_danger",{ascending:false});
  if (process.env.MAINTSI_REVIEW_SORT !== "oldest") query = query.order("ai_priority",{ascending:true,nullsFirst:false});
  const [result, counts, buildings] = await Promise.all([
    query.order("review_since").order("id").range((page-1)*size,page*size-1),
    client.rpc("gm_review_counts",{p_cutoff:cutoff}).single<Record<(typeof metrics)[number][0],number>>(),
    client.from("pilot_buildings").select("slot,name").order("slot"),
  ]);
  const href = (next: number) => {
    const query = new URLSearchParams();
    for (const key of ["q","reason","priority","building","state","date","danger"]) if (value(key)) query.set(key,value(key));
    query.set("page",String(next));
    return `/gm/review?${query}`;
  };

  return <>
    <AssessmentRefresh />
    <StaffHeading title="Human review" description="Verify the evidence, review assessment failures and respond to student clarification." />
    {counts.error || !counts.data ? <p role="alert" className="mt-3 text-red-800">Review counts unavailable.</p> :
      <dl className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">{metrics.map(([key,label]) =>
        <div key={key} className="rounded-xl border border-line bg-white p-3"><dt>{label}</dt>
          <dd className="font-bold">{key==="overdue" && !cutoff ? "Set review deadline" : counts.data[key]}</dd></div>)}</dl>}
    <Card className="mt-4">
      <form action="/gm/review" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label>Search<input name="q" defaultValue={value("q")} placeholder="Email, room or description" /></label>
        <label>Review reason<select name="reason" defaultValue={reason}><option value="">All reasons</option>
          {Object.entries(reasons).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>
        <label>Building<select name="building" defaultValue={building}><option value="">All buildings</option>
          {buildings.data?.map(item=><option key={item.slot} value={item.slot}>{item.name}</option>)}</select></label>
        <label>AI priority<select name="priority" defaultValue={priority}><option value="">All priorities</option>
          {priorities.map(item=><option key={item}>{item}</option>)}<option value="pending">Unavailable</option></select></label>
        <label>Review state<select name="state" defaultValue={state}><option value="">All states</option>
          <option>Awaiting Human Review</option><option>Awaiting Student Information</option></select></label>
        <label>Submitted date (UTC)<input type="date" name="date" defaultValue={date} /></label>
        <label>Possible danger<select name="danger" defaultValue={danger}><option value="">All</option>
          <option value="true">Flagged</option><option value="false">Unflagged</option></select></label>
        <Button className="self-end">Apply filters</Button>
      </form>
    </Card>
    <Card className="mt-4">
      {result.error ? <p role="alert" className="text-red-800">Review queue could not be loaded.</p> :
        !result.data?.length ? <p>No review requests on this page.</p> :
        <div tabIndex={0} role="region" aria-label="Review requests" className="overflow-x-auto">
          <table className="responsive-table w-full min-w-[62rem] text-left text-sm">
            <thead className="bg-slate-100"><tr>{["Request","Student","Residence","Report","AI priority","Review reason","Status","Submitted","Review age"].map(title =>
              <th scope="col" key={title} className="p-3">{title}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">{result.data.map(row => <tr key={row.id} className={row.possible_danger ? "bg-red-50" : ""}>
              <td data-label="Request" className="p-3"><Link className="font-semibold text-burgundy underline" href={`/gm/${row.id}/review`}>Open {row.id.slice(0,8)}</Link></td>
              <td data-label="Student" className="p-3">{row.student_email ?? "Unavailable"}</td><td data-label="Residence" className="p-3">{row.building_name} · {row.room}</td>
              <td data-label="Report" className="p-3">{row.description}</td><td data-label="AI priority" className="p-3"><PriorityBadge priority={row.ai_priority as Priority|null} />
                {row.possible_danger && <p className="font-semibold text-red-900">Possible immediate danger</p>}</td>
              <td data-label="Review reason" className="p-3">{reasons[row.reason]}</td><td data-label="Status" className="p-3">{row.status}</td>
              <td data-label="Submitted" className="p-3">{campusTime(row.submitted_at)}</td>
              <td data-label="Review age" className="p-3">{Math.max(0,Math.floor((Date.now()-Date.parse(row.review_since))/60000))} min</td>
            </tr>)}</tbody>
          </table>
        </div>}
      <nav className="mt-3 flex gap-4 text-sm font-semibold text-burgundy">
        {page>1 && <Link href={href(page-1)}>Previous</Link>}
        {(result.count ?? 0)>page*size && <Link href={href(page+1)}>Next</Link>}
      </nav>
    </Card>
    <StaffConnections current="/gm/review" gm={role === "gm"} />
  </>;
}
