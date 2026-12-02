import Link from "next/link";
import { ArrowRight, ArrowUpRight, CalendarDays, ClipboardCheck, ClipboardList, ShieldAlert, Wrench, BarChart3, FlaskConical, CircleUserRound, CheckCircle2 } from "lucide-react";
import { StaffHeading } from "@/components/staff-shell";
import { PriorityBadge } from "@/components/priority-badge";
import { campusTime } from "@/lib/format";
import { staffRequestLink } from "@/lib/staff-links";
import type { RequestCounts, RequestDetail } from "@/lib/requests";
import base from "./student-shell.module.css";
import styles from "./staff-shell.module.css";

type SummaryRequest = Pick<RequestDetail, "id" | "description" | "building_name" | "room" | "submitted_at" | "status" | "priority" | "possible_danger" | "acknowledged_at">;
type SummaryVisit = { id: string; request_id: string; building_name: string; room: string; starts_at: string; ends_at: string; state: string };
export type StaffOverviewData = {
  counts: RequestCounts | null; activeAlerts: number | null; upcoming: number | null; work: number | null;
  requests: SummaryRequest[]; attention: SummaryRequest[]; visits: SummaryVisit[]; changes: SummaryVisit[];
  errors: { requests: boolean; attention: boolean; visits: boolean; changes: boolean; evaluation: boolean };
};
export function StaffOverview({ data, gm, evaluator }: { data: StaffOverviewData; gm: boolean; evaluator: boolean }) {
  const metrics = [
    { label: "Awaiting acknowledgment", value: data.counts?.unacknowledged, href: "/gm/requests?ack=no", icon: ClipboardCheck },
    { label: "Needs human review", value: data.counts?.awaiting_review, href: "/gm/review", icon: ClipboardList },
    { label: "Upcoming confirmed visits", value: data.upcoming, href: "/gm/visits?state=Confirmed&period=upcoming", icon: CalendarDays },
    ...(gm ? [{ label: "Active emergency alerts", value: data.activeAlerts, href: "/gm/emergencies?alertState=active", icon: ShieldAlert }] : [{ label: "Work in progress", value: data.work, href: "/gm/work?status=In+Progress", icon: Wrench }]),
  ];
  const tools = [
    { href: "/gm/requests", title: "Requests", description: "Search every report, review evidence and acknowledge requests.", icon: ClipboardList },
    { href: "/gm/review", title: "Human review", description: "Verify assessments, ask for clarification and review student replies.", icon: ClipboardCheck },
    ...(gm ? [{ href: "/gm/emergencies", title: "Emergency alerts", description: "Review active alerts, acknowledgments and safety history.", icon: ShieldAlert }] : []),
    { href: "/gm/visits", title: "Visits", description: "Plan visit windows, manage changes and check confirmations.", icon: CalendarDays },
    { href: "/gm/work", title: "Work & repairs", description: "Follow scheduled and active repairs. Add updates from each request.", icon: Wrench },
    { href: "/gm/resolutions", title: "Resolutions", description: "Review completed repairs, reopened issues and student feedback.", icon: CheckCircle2 },
    ...(gm ? [{ href: "/gm/operations", title: "Reports", description: "Track response times, visit confirmations and system health.", icon: BarChart3 }] : []),
    ...(evaluator ? [{ href: "/gm/evaluation", title: "AI evaluation", description: "Compare evaluation runs and grade explanations against evidence.", icon: FlaskConical }] : []),
    { href: "/gm/account", title: "Account & access", description: "Check your role, building access and account details.", icon: CircleUserRound },
  ];
  return <>
    <StaffHeading title="A little care. A better campus." description="Your overview of residence maintenance — from the first report to the final repair." action={<Link className={base.primary} href="/gm/requests"><ClipboardList size={16} aria-hidden="true" /> Open requests</Link>} />
    {!gm && <p className={styles.notice}>Read-only reviewer · You can view requests for your assigned buildings. GM staff record maintenance decisions and actions.</p>}
    {gm && data.activeAlerts !== null && data.activeAlerts > 0 && <p className={styles.error} role="status"><ShieldAlert size={17} className="inline mr-2" aria-hidden="true" />{data.activeAlerts} unresolved emergency {data.activeAlerts === 1 ? "alert" : "alerts"}. <Link className="font-semibold underline" href="/gm/emergencies?alertState=active">Review safety alerts →</Link></p>}
    <section className={styles.hero}><div><small>YOUR CAMPUS, IN GOOD HANDS</small><h2>See what needs attention.<br /><em>Keep every step connected.</em></h2><p>Review the evidence, coordinate a visit, and follow each request through to resolution.</p><Link href="/gm/requests?ack=no" className={base.primary}>Review incoming requests <ArrowUpRight size={16} aria-hidden="true" /></Link></div><div className={styles.heroSteps}><Link href="/gm/review">01 <strong>Review & prioritize</strong><span>Evidence first. Human judgment.</span></Link><Link href="/gm/visits">02 <strong>Coordinate the visit</strong><span>A time that works for everyone.</span></Link><Link href="/gm/work">03 <strong>Repair & follow through</strong><span>Updates, completion and feedback.</span></Link></div></section>
    <section className={styles.metrics} aria-label="Maintenance overview">{metrics.map(({ label, value, href, icon: Icon }) => <Link href={href} className={styles.metric} key={label} data-danger={label === "Active emergency alerts" && (value ?? 0) > 0}><span><Icon size={18} aria-hidden="true" /><ArrowUpRight size={14} aria-hidden="true" /></span><strong>{value ?? "—"}</strong><small>{label}{value == null && " · unavailable"}</small></Link>)}</section>
    <div className={styles.columns}><div className={styles.stack}>
      <section className={styles.panel}><div className={styles.panelHeader}><div><small>YOUR NEXT STEPS</small><h2>Needs attention</h2></div><Link href="/gm/requests?ack=no">Open queue <ArrowRight size={13} aria-hidden="true" /></Link></div><p className={styles.muted}>Up to six requests and three visit changes. Safety flags appear first.</p>
        {data.errors.attention ? <p className={styles.error} role="alert">Attention requests could not be loaded.</p> : data.attention.map(request => <Link key={request.id} href={staffRequestLink(request.id, gm && request.possible_danger ? "safety" : ["Awaiting Human Review", "Reopened"].includes(request.status) ? "review" : "overview")} className={styles.item} data-danger={request.possible_danger}><span>{request.possible_danger ? "REVIEW SAFETY EVIDENCE" : request.status === "Reopened" ? "REOPENED ISSUE" : request.status === "Awaiting Human Review" ? "HUMAN REVIEW" : "ACKNOWLEDGMENT NEEDED"}</span><h3>{request.description.slice(0, 110)}</h3><p>{request.building_name} · Room {request.room} · {request.status} →</p></Link>)}
        {data.errors.changes ? <p className={styles.error} role="alert">Visit changes could not be loaded.</p> : data.changes.map(visit => <Link key={visit.id} className={styles.item} href={staffRequestLink(visit.request_id, "visits")}><span>VISIT CHANGE REQUESTED</span><h3>{visit.building_name} · Room {visit.room}</h3><p>Review the student’s alternative availability →</p></Link>)}
        {!data.errors.attention && !data.errors.changes && !data.attention.length && !data.changes.length && <div className={styles.empty}><CheckCircle2 size={25} aria-hidden="true" /><strong>You’re up to date.</strong><p>No pending acknowledgment, review, safety or visit-change items were found.</p></div>}
      </section>
      <section className={styles.panel}><div className={styles.panelHeader}><div><small>FROM REPORT TO REPAIR</small><h2>Recent requests</h2></div><Link href="/gm/requests">View all <ArrowRight size={13} aria-hidden="true" /></Link></div>{data.errors.requests ? <p role="alert" className={styles.error}>Recent requests could not be loaded.</p> : data.requests.length ? data.requests.map(request => <Link key={request.id} className={styles.item} href={staffRequestLink(request.id)}><div className={styles.itemHeading}><PriorityBadge priority={request.priority} /><span>{request.status}</span></div><h3>{request.description.slice(0, 110)}</h3><p>{request.building_name} · Room {request.room} · {campusTime(request.submitted_at)}</p></Link>) : <div className={styles.empty}><ClipboardList size={25} aria-hidden="true" /><strong>No requests yet.</strong><p>Student reports will appear here when submitted.</p></div>}</section>
    </div><div className={styles.stack}>
      <section className={styles.panel}><div className={styles.panelHeader}><div><small>PLAN AHEAD</small><h2>Upcoming visits</h2></div><Link href="/gm/visits?period=upcoming">View schedule <ArrowRight size={13} aria-hidden="true" /></Link></div>{data.errors.visits ? <p className={styles.error} role="alert">Upcoming visits could not be loaded.</p> : data.visits.length ? data.visits.map(visit => <Link className={styles.visit} href={staffRequestLink(visit.request_id, "visits")} key={visit.id}><span><CalendarDays size={19} aria-hidden="true" /></span><div><strong>{visit.building_name} · Room {visit.room}</strong><p>{campusTime(visit.starts_at)}</p><p>{visit.state} →</p></div></Link>) : <div className={styles.empty}><CalendarDays size={25} aria-hidden="true" /><strong>No upcoming visits.</strong><p>Proposed and confirmed visit windows will appear here.</p></div>}</section>
      <section className={styles.panel}><div className={styles.panelHeader}><div><small>THE BIGGER PICTURE</small><h2>Request totals</h2></div></div>{data.counts ? <dl className="grid grid-cols-2 gap-5">{[["All requests",data.counts.total,"/gm/requests"],["High priority",data.counts.high,"/gm/requests?priority=High"],["Normal priority",data.counts.normal,"/gm/requests?priority=Normal"],["Resolved",data.counts.resolved,"/gm/requests?status=Resolved"]].map(([label, value, href]) => <div key={String(label)}><dt className={styles.muted}>{label}</dt><dd><Link href={String(href)} className="text-2xl font-semibold">{value} <ArrowUpRight className="inline" size={13} aria-hidden="true" /></Link></dd></div>)}</dl> : <p role="alert" className={styles.error}>Request totals unavailable.</p>}</section>
      <section className={styles.notice}><strong>One request. Every step.</strong><p className="mt-2">Open any report to move between its assessment, human review, visit windows, repair updates and full history.</p></section>
    </div></div>
    <div className={styles.panelHeader + " mt-8"}><div><small>EVERYTHING IN ITS PLACE</small><h2>Your workspace tools</h2></div></div>
    {data.errors.evaluation && <p role="alert" className={styles.error}>AI evaluation access could not be verified. Check Account & access or reload.</p>}
    <nav className={styles.tools} aria-label="All staff tools">{tools.map(({ href, title, description, icon: Icon }) => <Link key={href} href={href} className={styles.tool}><Icon size={21} aria-hidden="true" /><div><strong>{title} <ArrowUpRight size={12} className="inline" aria-hidden="true" /></strong><p>{description}</p></div></Link>)}</nav>
  </>;
}
