import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { StudentHeading, StudentEmpty, StudentError } from "@/components/student-shell";
import { StudentRequestList } from "@/components/student-request-list";
import { requireStudent, requestColumns, withStudentPriorities, pageNumber, type StudentRequest } from "@/lib/student";
import styles from "@/components/student-shell.module.css";
export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ filter?: string; q?: string; page?: string }> }) {
  const { client, user } = await requireStudent();
  const params = await searchParams;
  const filter = ["all", "active", "awaiting", "resolved"].includes(params.filter || "") ? params.filter! : "all";
  const search = (params.q || "").trim().slice(0, 120); const page = pageNumber(params.page); const start = (page - 1) * 12;
  let query = client.from("maintenance_requests").select(requestColumns, { count: "exact" }).eq("student_id", user.id);
  if (filter === "active") query = query.neq("status", "Resolved");
  if (filter === "resolved") query = query.eq("status", "Resolved");
  if (filter === "awaiting") query = query.eq("status", "Awaiting Student Information");
  if (search) query = query.ilike("description", `%${search.replace(/[\\%_]/g, "\\$&")}%`);
  const result = await query.order("submitted_at", { ascending: false }).order("id").range(start, start + 11).returns<StudentRequest[]>();
  const priorities = await withStudentPriorities(client, result.data || []);
  const link = (p: number) => `/student/requests?${new URLSearchParams({ filter, q: search, page: String(p) })}`;
  return <><StudentHeading title="My requests" description="Every report, from the first photo to the final repair." action={<Link href="/student/report" className={styles.primary}><Plus size={16} aria-hidden="true" /> New request</Link>} /><form method="get" action="/student/requests" className={styles.filters} aria-label="Filter your requests"><label><span>Search descriptions</span><div className={styles.searchInput}><Search size={16} aria-hidden="true" /><input type="search" name="q" defaultValue={search} placeholder="Search your requests" maxLength={120} /></div></label><label><span>Show</span><select name="filter" defaultValue={filter}><option value="all">All requests</option><option value="active">Active requests</option><option value="awaiting">Awaiting my reply</option><option value="resolved">Resolved requests</option></select></label><button type="submit" className={styles.secondary}>Apply filters</button>{(search || filter !== "all") && <Link className={styles.textLink} href="/student/requests">Clear</Link>}</form><section className={styles.panel}>{result.error ? <StudentError /> : <><div className={styles.panelHeading}><h2>{result.count || 0} request{result.count === 1 ? "" : "s"}</h2><span className={styles.muted}>Page {page}</span></div>{priorities.rows.length ? <StudentRequestList rows={priorities.rows} prioritiesUnavailable={priorities.error} /> : <StudentEmpty title={search || filter !== "all" ? "No requests match these filters" : "No requests yet"}><Link href={search || filter !== "all" ? "/student/requests" : "/student/report"}>{search || filter !== "all" ? "Show all requests" : "Report your first problem"}</Link></StudentEmpty>}<nav className={styles.pagination} aria-label="Request pages">{page > 1 && <Link href={link(page - 1)}>← Newer requests</Link>}{(result.count || 0) > start + 12 && <Link href={link(page + 1)}>Older requests →</Link>}</nav></>}</section></>;
}
