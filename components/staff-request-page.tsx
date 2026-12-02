import Link from "next/link";
import { notFound } from "next/navigation";
import { RequestWork } from "@/components/request-work";
import { RequestVisits } from "@/components/request-visits";
import { RequestReview } from "@/components/request-review";
import { EmergencyHistory } from "@/components/emergency-history";
import { StaffRequestHeader } from "@/components/staff-request-header";
import { StaffLegacyRequest } from "@/components/staff-legacy-links";
import { AssessmentRefresh } from "@/components/assessment-refresh";
import { PriorityBadge } from "@/components/priority-badge";
import { Card } from "@/components/ui";
import { campusTime } from "@/lib/format";
import { assessmentStateText, type RequestAssessment } from "@/lib/requests";
import { getStaffRequest } from "@/lib/staff-workspace";
import { staffRequestLink, type StaffSection } from "@/lib/staff-links";
import styles from "./staff-shell.module.css";

export async function StaffRequestPage({ id, section = "overview" }: { id: string; section?: StaffSection }) {
  const { client, role, request } = await getStaffRequest(id);
  if (section === "safety" && role !== "gm") notFound();
  const [job, assessments, audit] = await Promise.all([
    section === "overview" ? client.from("ai_assessment_jobs").select("state,attempts,error_code,finished_at").eq("request_id", id).maybeSingle() : null,
    section === "review" ? client.from("request_assessments").select("id,priority,emergency_flag,explanation,assessed_at,source,model_version,prompt_version,reviewer_id,provisional").eq("request_id", id).order("assessed_at", { ascending: false }).order("id", { ascending: false }).returns<(RequestAssessment & { id: number; provisional: boolean })[]>() : null,
    section === "history" ? client.from("request_audit").select("id,action,actor_id,occurred_at").eq("request_id", id).order("occurred_at", { ascending: false }).order("id", { ascending: false }) : null,
  ]);
  return <>
    {section === "overview" && <StaffLegacyRequest id={id} />}
    <AssessmentRefresh /><StaffRequestHeader request={request} section={section} gm={role === "gm"} />
    {section === "overview" && <div className={styles.columns}>
<Card>
        <h2 className="text-xl font-bold">Student report</h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div><dt className="text-xs font-semibold text-muted">Student</dt><dd className="break-all">{request.student_email ?? request.student_id}</dd></div>
          <div><dt className="text-xs font-semibold text-muted">Location</dt><dd className="break-words">{request.building_name} · Room {request.room}</dd></div>
          <div><dt className="text-xs font-semibold text-muted">Submitted</dt><dd><time dateTime={request.submitted_at}>{campusTime(request.submitted_at)}</time></dd></div>
          <div><dt className="text-xs font-semibold text-muted">Availability</dt><dd className="whitespace-pre-wrap break-words">{request.availability}</dd></div>
          <div className="sm:col-span-2"><dt className="text-xs font-semibold text-muted">Description</dt><dd className="mt-1 whitespace-pre-wrap break-words">{request.description}</dd></div>
        </dl>
        <figure className="mt-5">
          <a href={`/api/requests/${id}/photo`} target="_blank" rel="noopener noreferrer" className="block rounded-xl bg-slate-50">
            <img src={`/api/requests/${id}/photo`} alt="Photo uploaded with the maintenance request"
              className="max-h-[26rem] w-full rounded-xl border border-line object-contain" />
          </a>
          <figcaption className="mt-2 text-xs text-muted">Submitted photo · Select to open at full size</figcaption>
        </figure>
      </Card><div className={styles.stack}><Card>
          <h2 className="text-xl font-bold">Status and assessment</h2>
          <p className="mt-2 text-sm text-muted">{assessmentStateText[request.assessment_state]}</p>
          {request.possible_danger && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-900">
            Possible immediate danger. Check the report and follow the approved GM procedure.
          </p>}
          {job?.error && <p className="mt-3 text-sm text-red-800">Assessment job details unavailable.</p>}
          {job?.data?.error_code && <p className="mt-3 text-sm text-red-800">
            Analysis error <code>{job?.data.error_code}</code> · {job?.data.attempts} worker attempt(s)
          </p>}
          <dl className="mt-4 space-y-4 text-sm">
            <div><dt className="text-xs font-semibold text-muted">Request status</dt><dd className="mt-1 font-semibold">{request.status}</dd></div>
            <div><dt className="text-xs font-semibold text-muted">Priority</dt><dd className="mt-1"><PriorityBadge priority={request.priority} /></dd></div>
            <div><dt className="text-xs font-semibold text-muted">Emergency flag</dt><dd className={request.emergency_flag ? "font-semibold text-red-800" : ""}>
              {request.emergency_flag === null ? "No effective assessment" : request.emergency_flag ? "Possible immediate danger" : "No immediate danger flagged"}
            </dd></div>
            {request.explanation && <div>
              <dt className="text-xs font-semibold text-muted">{request.source === "ai" ? "AI explanation" : "Reviewer explanation"}</dt>
              <dd className="mt-1 whitespace-pre-wrap break-words">{request.explanation}</dd>
            </div>}
            {request.assessed_at && <div><dt className="text-xs font-semibold text-muted">Assessment recorded</dt>
              <dd><time dateTime={request.assessed_at}>{campusTime(request.assessed_at)}</time></dd>
              {request.model_version && <dd className="break-words text-xs text-muted">Model {request.model_version} · Prompt {request.prompt_version}</dd>}
            </div>}
            <div><dt className="text-xs font-semibold text-muted">GM acknowledgment</dt>
              {request.acknowledged_at ? <dd>
                <time dateTime={request.acknowledged_at}>{campusTime(request.acknowledged_at)}</time>
                <p className="break-all text-xs text-muted">Staff ID {request.acknowledged_by}</p>
              </dd> : <dd>Unacknowledged</dd>}
            </div>
          </dl>
        </Card>
      <section className={styles.notice}><strong>Continue this request</strong><nav className="grid gap-2 mt-3" aria-label="Request next steps"><Link className="min-h-9" href={staffRequestLink(id, "review")}>Review the assessment & clarification →</Link><Link className="min-h-9" href={staffRequestLink(id, "visits")}>Coordinate a visit →</Link><Link className="min-h-9" href={staffRequestLink(id, "progress")}>Follow repair progress →</Link><Link className="min-h-9" href={staffRequestLink(id, "history")}>Open full request history →</Link></nav></section>
    </div></div>}
    {section === "safety" && <><EmergencyHistory client={client} requestId={id} /><section className={styles.notice}><strong>Safety history stays connected to this report.</strong><p className="mt-2">Recorded alerts, delivery attempts and approvals appear above when available. A possible-danger flag alone does not confirm an emergency.</p><Link className="inline-flex min-h-10 items-center" href={staffRequestLink(id)}>Review the original report & assessment →</Link></section></>}
    {section === "review" && <><RequestReview id={id} status={request.status} state={request.assessment_state} role={role} client={client} ai={assessments?.data?.find(item => item.source === "ai")} />
      <Card className="mt-5"><h2 className="text-xl font-bold">Assessment history</h2>{assessments?.error ? <p role="alert" className={styles.error}>Assessment history could not be loaded.</p> : !assessments?.data?.length ? <p className={styles.muted}>No assessment recorded yet.</p> : <ol className="mt-3 divide-y divide-line">{assessments.data.map(item => <li key={item.id} className="space-y-2 py-4 text-sm"><div className="flex gap-2 items-center flex-wrap"><PriorityBadge priority={item.priority} /><span>{item.source === "human" ? "GM review" : item.provisional ? "Provisional AI output" : "AI output"}</span></div><p className="whitespace-pre-wrap">{item.explanation}</p><p className={styles.muted}>{item.emergency_flag ? "Danger flagged" : "Danger not flagged"} · {campusTime(item.assessed_at)}</p><p className="text-xs text-muted break-all">{item.source === "ai" ? `Model ${item.model_version} · Prompt ${item.prompt_version}` : `Reviewer ${item.reviewer_id}`}</p></li>)}</ol>}</Card>
    </>}
    {section === "visits" && <RequestVisits student={request.student_email} client={client} id={id} status={request.status} role={role} state={request.assessment_state} priority={request.priority} danger={request.possible_danger} location={`${request.building_name} · Room ${request.room}`} availability={request.availability} />}
    {section === "progress" && <RequestWork client={client} id={id} status={request.status} role={role} student={request.student_email} priority={request.priority} danger={request.possible_danger} location={`${request.building_name} · Room ${request.room}`} />}
    {section === "history" && <Card><h2 className="text-xl font-bold">Request history</h2>{audit?.error ? <p role="alert" className={styles.error}>Request history could not be loaded.</p> : !audit?.data?.length ? <p className={styles.muted}>No history recorded yet.</p> : <ol className="mt-3 divide-y divide-line">{audit.data.map(event => <li key={event.id} className="py-4 text-sm"><p className="font-semibold">{event.action}</p><time className={styles.muted} dateTime={event.occurred_at}>{campusTime(event.occurred_at)}</time><p className="break-all text-xs text-muted">{event.actor_id ? `Actor ID ${event.actor_id}` : "System"}</p></li>)}</ol>}</Card>}
  </>;
}
