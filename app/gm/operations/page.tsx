import { StaffHeading, StaffConnections } from "@/components/staff-shell";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { requireStaff } from "@/lib/staff";

type Metrics={
  acknowledgment:{priority:string;path:string;requests:number;acknowledged:number;median_seconds:number|null;
    baseline_samples:number|null;baseline_median_seconds:number|null;improvement_percent:number|null}[];
  visits:{proposals:number;confirmed:number};
  feedback:{responses:number;average:number|null;distribution:number[]};
  emergency:{alerts:number;escalated:number;unacknowledged:number;acknowledged:number;median_ack_seconds:number|null};
  provider_failures:number;
  health:Record<string,number|null>;
  review?:{cohort_requests:number;referred_requests:number;pending_review_cases:number;median_pending_review_seconds:number|null};
};
const labels:Record<string,string>={
  ai_failed:"Failed AI jobs",ai_provider_http_failures:"AI provider HTTP failures",ai_backlog:"AI backlog",
  ai_expired_leases:"Expired AI leases",emergency_backlog:"Due emergency jobs",
  emergency_unacknowledged:"Open unacknowledged alerts",emergency_configuration_failures:"Open alert configuration failures",
  pending_review:"Pending human reviews",overdue:"Overdue maintenance requests",
};

function dateStart(value:string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date=new Date(value+"T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value ? date : null;
}

export default async function Operations({searchParams}:{searchParams:Promise<{from?:string;through?:string}>}) {
  const {client,role}=await requireStaff();
  if (role!=="gm") notFound();
  const params=await searchParams;
  const now=new Date();
  const from=params.from??new Date(now.getTime()-14*86400000).toISOString().slice(0,10);
  const through=params.through??now.toISOString().slice(0,10);
  const fromDate=dateStart(from), end=dateStart(through);
  const overdue=Number(process.env.MAINTSI_PILOT_OVERDUE_MINUTES);
  const result=fromDate && end && fromDate<=end ? await client.rpc("pilot_operational_metrics",{
    p_from:fromDate.toISOString(),p_to:new Date(end.getTime()+86400000).toISOString(),
    p_overdue_minutes:Number.isSafeInteger(overdue)&&overdue>0&&overdue<=525600 ? overdue : null,
  }) : null;
  const data=result?.data as Metrics | null | undefined;
  return <>
    <StaffHeading title="Reports & operations" description="Measure response times, maintenance outcomes and the health of your pilot." />
    <Card className="mt-4"><form action="/gm/operations" className="flex flex-wrap items-end gap-3">
      <label>From (UTC)<input name="from" type="date" defaultValue={from} required /></label>
      <label>Through (UTC)<input name="through" type="date" defaultValue={through} required /></label>
      <Button>Apply dates</Button>
    </form></Card>
    {!data ? <p role="alert" className="mt-4 text-red-800">{result ? "Operational data unavailable. Check the database connection and migration." :
      "Choose a valid reporting date range."}</p> : <>
      <Card className="mt-4">
        <h2 className="text-xl font-bold">GM acknowledgment</h2>
        <p className="mt-1 text-sm text-muted">Time from submission to explicit GM acknowledgment. Priority and review path are taken at acknowledgment.</p>
        {data.acknowledgment.length ? <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Acknowledgment metrics">
          <table className="responsive-table w-full min-w-[40rem] text-left text-sm">
            <thead><tr>{["Priority","Path","Acknowledged","Median","Baseline median","Reduction"].map(label=><th key={label} scope="col" className="p-2">{label}</th>)}</tr></thead>
            <tbody>{data.acknowledgment.map(row=><tr className="border-t border-line" key={row.priority+row.path}>
              <td data-label="Priority" className="p-2">{row.priority}</td><td data-label="Path">{row.path}</td><td data-label="Acknowledged">{row.acknowledged}/{row.requests}</td>
              <td data-label="Median">{row.median_seconds===null?"—":`${row.median_seconds} s`}</td>
              <td data-label="Baseline median">{row.baseline_median_seconds===null?"No baseline":`${row.baseline_median_seconds} s · n=${row.baseline_samples}`}</td>
              <td data-label="Reduction">{row.improvement_percent===null?"—":`${row.improvement_percent}%`}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="mt-2 text-sm">No classified Emergency or High submissions in this window.</p>}
        <p className="mt-2 text-sm text-muted">Pilot target · 30% median reduction versus baseline.</p>
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card><h2 className="font-bold">Student-confirmed visits</h2>
          <p className="mt-2">{data.visits.confirmed}/{data.visits.proposals}{data.visits.proposals>0 &&
            ` · ${(100*data.visits.confirmed/data.visits.proposals).toFixed(1)}%`}</p>
          <p className="text-sm text-muted">Target · 90%. Includes every proposal in the window, including replacements.</p></Card>
        <Card><h2 className="font-bold">Student satisfaction</h2>
          <p className="mt-2">{data.feedback.average===null?"No ratings":`${data.feedback.average}/5`} · {data.feedback.responses} responses</p>
          {data.feedback.responses<30 && <p className="text-sm text-muted">Indicative · Fewer than 30 responses.</p>}
          <p className="mt-2 text-sm">{data.feedback.distribution.map((n,i)=>`${i+1}★: ${n}`).join(" · ")}</p></Card>
        <Card><h2 className="font-bold">Emergency operations</h2>
          <p className="mt-2 text-sm">{data.emergency.alerts} alerts · {data.emergency.escalated} escalated · {data.emergency.unacknowledged} open unacknowledged</p>
          <p className="mt-1 text-sm">{data.provider_failures} failed or unknown delivery attempts</p>
          <p className="text-sm">Median alert acknowledgment · {data.emergency.median_ack_seconds===null?"No samples":`${data.emergency.median_ack_seconds} s`}</p>
          <p className="text-sm text-muted">False alarms require a reviewed label. No such data is configured.</p></Card>
      </div>
      <Card className="mt-4"><h2 className="text-xl font-bold">Human review workload</h2>
        {data.review ? <>
        <p className="mt-2 text-sm">Referred requests in submission cohort · {data.review.referred_requests}/{data.review.cohort_requests}
          {data.review.cohort_requests>0 && ` · ${(100*data.review.referred_requests/data.review.cohort_requests).toFixed(1)}%`}</p>
        <p className="text-sm">Pending cases · {data.review.pending_review_cases} · Median age · {
          data.review.median_pending_review_seconds===null ? "No pending cases" : `${data.review.median_pending_review_seconds} s`}</p>
        <p className="text-xs text-muted">Referral count uses recorded human-review audit events. Pending age covers current open reviews across all dates.</p>
        </> : <p role="status" className="mt-2 text-sm text-muted">
          Human review metrics are unavailable. Ask the administrator to apply the agent safety database migration to this Supabase project.
        </p>}
      </Card>
      <Card className="mt-4"><h2 className="text-xl font-bold">Current system health</h2>
        <dl className="mt-3 grid grid-cols-2 gap-4 lg:grid-cols-4">{Object.entries(data.health).map(([key,v])=><div key={key}>
          <dt className="text-sm text-muted">{labels[key]??key}</dt><dd className="font-bold">{v??"Threshold not configured"}</dd>
        </div>)}</dl>
      </Card>
    </>}
    <StaffConnections current="/gm/operations" gm={role === "gm"} />
  </>;
}
