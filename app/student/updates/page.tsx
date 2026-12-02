import Link from "next/link";
import { StudentHeading, StudentEmpty, StudentError } from "@/components/student-shell";
import { StudentUpdatesList } from "@/components/student-updates-list";
import { requireStudent, type StudentUpdate } from "@/lib/student";
import { readUpdateCursor, encodeUpdateCursor, sortStudentUpdates } from "@/lib/student-updates";
import styles from "@/components/student-shell.module.css";
export default async function UpdatesPage({ searchParams }: { searchParams: Promise<{ filter?: string; before?: string }> }) {
  const { client, user } = await requireStudent(); const params = await searchParams;
  const filter = params.filter === "unread" ? "unread" : "all"; const before = readUpdateCursor(params.before);
  let reviews = client.from("student_review_notifications").select("id,request_id,message,created_at,read_at,maintenance_requests!inner(student_id)", { count: "exact" }).eq("maintenance_requests.student_id", user.id);
  let visits = client.from("visit_notifications").select("id,request_id,message,created_at,read_at,work_event_id", { count: "exact" }).eq("recipient_id", user.id);
  if (filter === "unread") { reviews = reviews.is("read_at", null); visits = visits.is("read_at", null); }
  // Merge two bounded streams by time, source and ID; no growing offset fetches.
  if (before) {
    const same = `created_at.lt.${before.at},and(created_at.eq.${before.at},id.lt.${before.id})`;
    if (before.source === "review") { reviews = reviews.or(same); visits = visits.lt("created_at", before.at); }
    else { visits = visits.or(same); reviews = reviews.lte("created_at", before.at); }
  }
  const [a, b] = await Promise.all([reviews.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(21), visits.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(21)]);
  const combined = sortStudentUpdates([...(a.data || []).map(r => ({ ...r, category: "review" as const })), ...(b.data || []).map(r => ({ ...r, category: r.work_event_id ? "work" as const : "visit" as const }))]);
  const rows: StudentUpdate[] = combined.slice(0, 20);
  const total = (a.count || 0) + (b.count || 0); const failed = !!a.error || !!b.error;
  const latest = `/student/updates?${new URLSearchParams({ filter })}`;
  const older = rows.length ? `/student/updates?${new URLSearchParams({ filter, before: encodeUpdateCursor(rows[rows.length - 1]) })}` : latest;
  return <><StudentHeading title="You’re in the loop." description="Clarification questions, visit proposals and repair updates — linked to the right request." /><nav className={styles.tabs} aria-label="Update lists"><Link href="/student/updates" aria-current={filter === "all" ? "page" : undefined}>All updates</Link><Link href="/student/updates?filter=unread" aria-current={filter === "unread" ? "page" : undefined}>Unread</Link></nav><section className={styles.panel}><div className={styles.panelHeading}><h2>{filter === "unread" ? "Unread updates" : "All updates"}</h2>{!failed && <span className={styles.muted}>{before ? "Older updates" : `${total} updates`}</span>}</div>{failed ? <StudentError /> : rows.length ? <StudentUpdatesList rows={rows} allowMarkRead /> : <StudentEmpty title="You’re all caught up"><p>{filter === "unread" ? "No unread updates." : "Your maintenance conversations and updates will appear here."}</p><Link href="/student/requests">View my requests</Link></StudentEmpty>}<nav className={styles.pagination} aria-label="Update pages">{before && <Link href={latest}>← Latest updates</Link>}{!failed && combined.length > 20 && <Link href={older}>Older updates →</Link>}</nav></section></>;
}
