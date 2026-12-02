import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { StudentShell, StudentError } from "@/components/student-shell";
import { StudentRequestHeader } from "@/components/student-request-header";
import { LegacyRequestAnchor } from "@/components/legacy-request-anchor";
import { RequestVisits } from "@/components/request-visits";
import { RequestWork } from "@/components/request-work";
import { RequestReview } from "@/components/request-review";
import { AssessmentRefresh } from "@/components/assessment-refresh";
import { notificationLabels } from "@/lib/emergency/labels";
import { campusTime } from "@/lib/format";
import { assessmentStateText, type Priority } from "@/lib/requests";
import { getStudentRequest } from "@/lib/student";
import { studentRequestLink, type StudentSection } from "@/lib/student-links";
import styles from "./student-shell.module.css";
export async function StudentRequestPage({ id, section = "overview" }: { id: string; section?: StudentSection }) {
  const { client, user, request } = await getStudentRequest(id);
  const [assessment, emergency] = await Promise.all([
    client.from("student_request_assessment").select("priority,explanation").eq("id", id).maybeSingle<{ priority: Priority | null; explanation: string | null }>(),
    client.rpc("student_emergency_state", { p_request: id }).maybeSingle<{ notification_state: string; acknowledged: boolean; escalated: boolean; resolved: boolean }>(),
  ]);
  const history = section === "history" ? await client.from("request_audit").select("id,action,occurred_at").eq("request_id", id).order("occurred_at").order("id") : null;
  const safety = process.env.MAINTSI_EMERGENCY_INSTRUCTIONS?.trim();
  return <StudentShell email={user.email}>
    {section === "overview" && <LegacyRequestAnchor id={id} />}
    <AssessmentRefresh />
    <StudentRequestHeader request={{ ...request, priority: assessment.data?.priority }} section={section} assessmentError={!!assessment.error} />
    {(request.possible_danger || assessment.data?.priority === "Emergency" || emergency.data) && <section className={styles.safetyWarning} aria-label="Safety warning"><h2><TriangleAlert size={20} aria-hidden="true" /> Possible immediate danger</h2>{safety && <p>{safety}</p>}<p>If there is immediate danger, follow the university’s official emergency procedures. Do not wait for a maintenance response.</p>{emergency.data && <p>{emergency.data.resolved ? "Safety alert resolved" : emergency.data.acknowledged ? "GM acknowledged the emergency alert" : notificationLabels[emergency.data.notification_state]}{emergency.data.escalated && " · Escalation initiated"}</p>}</section>}
    {emergency.error && <StudentError>Safety notification status could not be loaded. Follow the university’s official emergency procedures if there is danger.</StudentError>}
    {section === "overview" && <div className={styles.columns}><section className={styles.panel}><h2 className={styles.sectionTitle}>Your report</h2><p className={styles.muted}>{request.building_name} · Room {request.room}</p><a href={`/api/requests/${id}/photo`} target="_blank" rel="noopener noreferrer"><img className={styles.issuePhoto} src={`/api/requests/${id}/photo`} alt="Photo you submitted with this request" /></a><p className={styles.reportDescription}>{request.description}</p><dl className={styles.details}><div><dt>Your availability</dt><dd>{request.availability}</dd></div><div><dt>Submitted</dt><dd>{campusTime(request.submitted_at)}</dd></div><div><dt>Reference</dt><dd>{id}</dd></div></dl><a className={styles.textLink} href={`/api/requests/${id}/photo`} target="_blank" rel="noopener noreferrer">View original photo ↗</a></section><aside className={styles.stack}><section className={styles.panel}><h2 className={styles.sectionTitle}>Assessment</h2><p className={styles.muted}>{assessmentStateText[request.assessment_state]}</p>{assessment.error ? <StudentError>Assessment could not be loaded.</StudentError> : assessment.data?.explanation && <p className={styles.reportDescription}>{assessment.data.explanation}</p>}{request.assessment_state !== "assessed" && <p className={styles.muted}>Maintenance staff will verify your report before a priority is confirmed.</p>}</section><section className={styles.help}><h2>Everything stays connected.</h2><ul className={styles.accountLinks}><li><Link href={studentRequestLink(id, "visits")}>Visits →</Link><p>Review proposals and coordinate a time.</p></li><li><Link href={studentRequestLink(id, "progress")}>Progress & resolution →</Link><p>Follow repairs, confirm resolution or report an unresolved issue.</p></li><li><Link href={studentRequestLink(id, "review")}>Clarification →</Link><p>Answer questions or report an incorrect priority.</p></li><li><Link href={studentRequestLink(id, "history")}>Full status history →</Link></li></ul></section></aside></div>}
    {section === "visits" && <RequestVisits client={client} id={id} status={request.status} role="student" state={request.assessment_state} priority={assessment.data?.priority} danger={request.possible_danger} location={`${request.building_name} · Room ${request.room}`} availability={request.availability} />}
    {section === "progress" && <RequestWork client={client} id={id} status={request.status} role="student" priority={assessment.data?.priority} danger={request.possible_danger} location={`${request.building_name} · Room ${request.room}`} />}
    {section === "review" && <RequestReview id={id} status={request.status} state={request.assessment_state} role="student" client={client} />}
    {section === "history" && <section className={styles.panel}><h2 className={styles.sectionTitle}>Status history</h2>{history?.error ? <StudentError>Timeline could not be loaded.</StudentError> : !history?.data?.length ? <p className={styles.muted}>No status history recorded yet.</p> : <ol className={styles.history}>{history.data.map(event => <li key={event.id}><strong>{event.action}</strong><time dateTime={event.occurred_at}>{campusTime(event.occurred_at)}</time></li>)}</ol>}</section>}
  </StudentShell>;
}
