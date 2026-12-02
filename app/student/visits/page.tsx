import Link from "next/link";
import { StudentHeading, StudentEmpty, StudentError } from "@/components/student-shell";
import { StudentVisitsList } from "@/components/student-visits-list";
import { requireStudent, pageNumber, type StudentVisit } from "@/lib/student";
import styles from "@/components/student-shell.module.css";
export default async function VisitsPage({ searchParams }: { searchParams: Promise<{ view?: string; page?: string }> }) {
  const { client, user } = await requireStudent(); const params = await searchParams;
  const view = params.view === "history" ? "history" : "upcoming";
  const page = pageNumber(params.page); const start = (page - 1) * 12; const now = new Date().toISOString();
  let query = client.from("maintenance_visits").select("id,request_id,starts_at,ends_at,state,message,maintenance_requests!inner(student_id,description,building_name,room)", { count: "exact" }).eq("maintenance_requests.student_id", user.id);
  if (view === "upcoming") query = query.in("state", ["Confirmed", "Pending Confirmation", "Change Requested"]).gte("ends_at", now);
  else query = query.or(`ends_at.lt.${now},state.in.(Cancelled,Superseded)`);
  const result = await query.order("starts_at", { ascending: view === "upcoming" }).order("id").range(start, start + 11).returns<StudentVisit[]>();
  const link = (p: number) => `/student/visits?${new URLSearchParams({ view, page: String(p) })}`;
  return <><StudentHeading title="A time that works for you." description="Find proposed visits, confirm a time, or request a change. All times are campus time." /><nav className={styles.tabs} aria-label="Visit lists"><Link href="/student/visits" aria-current={view === "upcoming" ? "page" : undefined}>Upcoming & proposed</Link><Link href="/student/visits?view=history" aria-current={view === "history" ? "page" : undefined}>Visit history</Link></nav><section className={styles.panel}><div className={styles.panelHeading}><h2>{view === "upcoming" ? "Upcoming & proposed visits" : "Past & cancelled visits"}</h2>{!result.error && <span className={styles.muted}>{result.count || 0} visits</span>}</div>{result.error ? <StudentError /> : result.data?.length ? <StudentVisitsList rows={result.data} /> : <StudentEmpty title={view === "upcoming" ? "No upcoming visits" : "No visit history yet"}><p>{view === "upcoming" ? "When staff propose a visit, it will appear here and on the related request." : "Past and cancelled visit records will appear here."}</p><Link href="/student/requests">Go to my requests</Link></StudentEmpty>}<nav className={styles.pagination} aria-label="Visit pages">{!result.error && page > 1 && <Link href={link(page - 1)}>← Previous</Link>}{!result.error && (result.count || 0) > start + 12 && <Link href={link(page + 1)}>Next →</Link>}</nav></section></>;
}
