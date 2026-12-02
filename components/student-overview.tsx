import Link from "next/link";
import { ArrowRight, ArrowUpRight, Bell, CalendarDays, ClipboardList, MessageCircle, Plus } from "lucide-react";
import { StudentEmpty, StudentError, StudentHeading } from "@/components/student-shell";
import { StudentRequestList } from "@/components/student-request-list";
import { StudentVisitsList } from "@/components/student-visits-list";
import { StudentUpdatesList } from "@/components/student-updates-list";
import type { StudentRequest, StudentUpdate, StudentVisit } from "@/lib/student";
import styles from "./student-shell.module.css";
export type OverviewData = {
  active: number | null; waiting: number | null; upcoming: number | null; unread: number | null;
  requests: StudentRequest[]; attention: StudentRequest[]; visits: StudentVisit[]; updates: StudentUpdate[];
  requestError?: boolean; prioritiesError?: boolean; attentionError?: boolean; visitsError?: boolean; updatesError?: boolean;
};
export function StudentOverview({ data }: { data: OverviewData }) {
  const metrics = [
    { label: "Active requests", value: data.active, href: "/student/requests?filter=active", icon: ClipboardList },
    { label: "Awaiting your reply", value: data.waiting, href: "/student/requests?filter=awaiting", icon: MessageCircle },
    { label: "Upcoming visits", value: data.upcoming, href: "/student/visits", icon: CalendarDays },
    { label: "Unread updates", value: data.unread, href: "/student/updates?filter=unread", icon: Bell },
  ];
  return <>
    <StudentHeading title="A little care. A better day." description="Your maintenance requests, visits and updates — all connected." />
    <section className={styles.hero}><div><span>YOUR HOME ON CAMPUS</span><h2>Something needs<br /><em>a little attention?</em></h2><p>Tell us what’s happening. We’ll help you follow it through.</p><Link href="/student/report" className={styles.primary}><Plus size={17} aria-hidden="true" /> Report a problem <ArrowUpRight size={16} aria-hidden="true" /></Link></div><div className={styles.heroSteps}><span>01 <strong>Report</strong><small>A photo. A few details.</small></span><span>02 <strong>Stay connected</strong><small>Updates from maintenance.</small></span><span>03 <strong>Follow through</strong><small>Visits, repairs and resolution.</small></span></div></section>
    <section className={styles.metrics} aria-label="Your maintenance overview">{metrics.map(({ label, value, href, icon: Icon }) => <Link key={href} href={href}><span><Icon size={17} aria-hidden="true" /><ArrowUpRight size={14} aria-hidden="true" /></span><strong>{value ?? "—"}</strong><small>{label}</small></Link>)}</section>
    {(data.waiting === null || data.active === null || data.upcoming === null || data.unread === null) && <StudentError>Some overview totals are unavailable. Open the relevant page or reload to try again.</StudentError>}
    <div className={styles.columns}><div className={styles.stack}>
      <section className={styles.panel}><div className={styles.panelHeading}><div><span>YOUR REQUESTS</span><h2>Recent activity</h2></div><Link href="/student/requests">View all <ArrowRight size={14} aria-hidden="true" /></Link></div>{data.requestError ? <StudentError /> : data.requests.length ? <StudentRequestList rows={data.requests} prioritiesUnavailable={data.prioritiesError} /> : <StudentEmpty title="A fresh start"><p>No maintenance requests yet.</p><Link href="/student/report">Report your first problem</Link></StudentEmpty>}</section>
      <section className={styles.panel}><div className={styles.panelHeading}><div><span>STAY IN THE LOOP</span><h2>Latest updates</h2></div><Link href="/student/updates">All updates <ArrowRight size={14} aria-hidden="true" /></Link></div>{data.updatesError ? <StudentError /> : data.updates.length ? <StudentUpdatesList rows={data.updates} /> : <StudentEmpty title="You’re all caught up"><p>Updates from General Maintenance will appear here.</p></StudentEmpty>}</section>
    </div><div className={styles.stack}>
      <section className={`${styles.panel} ${styles.attention}`}><div className={styles.panelHeading}><div><span>NEXT STEPS</span><h2>Needs your response</h2></div><MessageCircle size={20} aria-hidden="true" /></div>{data.attentionError ? <StudentError /> : data.attention.length ? <ul className={styles.attentionList}>{data.attention.map(r => <li key={r.id}><strong>{r.description.slice(0, 80)}</strong><p>Maintenance needs a little more information.</p><Link href={`/requests/${r.id}/review`}>Answer clarification <ArrowRight size={13} aria-hidden="true" /></Link></li>)}</ul> : <p className={styles.muted}>No clarification questions waiting for your reply.</p>}<Link className={styles.textLink} href="/student/requests?filter=resolved">Review completed repairs <ArrowRight size={13} aria-hidden="true" /></Link></section>
      <section className={styles.panel}><div className={styles.panelHeading}><div><span>PLAN AHEAD</span><h2>Your next visits</h2></div><Link href="/student/visits">All visits <ArrowRight size={14} aria-hidden="true" /></Link></div>{data.visitsError ? <StudentError /> : data.visits.length ? <StudentVisitsList rows={data.visits} /> : <StudentEmpty title="No upcoming visits"><p>When maintenance proposes a visit, you can confirm it or request another time.</p></StudentEmpty>}</section>
      <section className={styles.help}><h2>One request. Every step.</h2><p>Open any request to find its photos, priority, visits, conversations and repair history.</p><Link href="/student/requests">Go to my requests <ArrowUpRight size={14} aria-hidden="true" /></Link></section>
    </div></div>
  </>;
}
