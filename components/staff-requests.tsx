import Link from "next/link";
import { ClipboardList, Search, Wrench } from "lucide-react";
import { StaffHeading, StaffConnections } from "@/components/staff-shell";
import { TriageList } from "@/components/triage-list";
import { AssessmentRefresh } from "@/components/assessment-refresh";
import { Button } from "@/components/ui";
import { requireStaff } from "@/lib/staff";
import { priorities, statuses, pendingAssessment, requestIdPattern, type QueueRow, type RequestDetail } from "@/lib/requests";
import styles from "./staff-shell.module.css";
import base from "./student-shell.module.css";

export async function StaffRequests({ params, work = false }: { params: Record<string, string | string[] | undefined>; work?: boolean }) {
  const { client, role } = await requireStaff();
  const read = (key: string) => typeof params[key] === "string" ? params[key] : "";
  const page = Math.min(10000, Math.max(1, Number.parseInt(read("page"), 10) || 1));
  const size = 15, path = work ? "/gm/work" : "/gm/requests";
  const search = read("q").trim().slice(0, 120).replace(/[^\p{L}\p{N}@._ -]/gu, "");
  const choices = work ? ["Scheduled", "In Progress", "Reopened"] : [...statuses];
  const status = choices.includes(read("status")) ? read("status") : "";
  const priority = [...priorities, pendingAssessment].includes(read("priority")) ? read("priority") : "";
  const building = ["1", "2"].includes(read("building")) ? read("building") : "";
  const ack = ["yes", "no"].includes(read("ack")) ? read("ack") : "";
  const date = read("date");
  const start = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  const validDate = start && Number.isFinite(start.getTime()) && start.toISOString().slice(0, 10) === date && !date.startsWith("0000") ? date : "";
  // Reuse the existing invoker-security view: reviewer building scope stays enforced by the database.
  let query = client.from("gm_requests").select("*", { count: "exact" });
  if (work) query = query.in("status", choices);
  if (status) query = query.eq("status", status);
  if (priority === pendingAssessment) query = query.is("priority", null);
  else if (priority) query = query.eq("priority", priority);
  if (building) query = query.eq("building_slot", Number(building));
  if (ack === "yes") query = query.not("acknowledged_at", "is", null);
  if (ack === "no") query = query.is("acknowledged_at", null);
  // Filter dates in UTC and label them explicitly, matching the other staff lists.
  if (validDate && start) query = query.gte("submitted_at", start.toISOString()).lt("submitted_at", new Date(start.getTime() + 86400000).toISOString());
  if (search) query = requestIdPattern.test(search) ? query.eq("id", search) : query.or(`student_email.ilike.*${search}*,description.ilike.*${search}*,room.ilike.*${search}*,building_name.ilike.*${search}*`);
  const [result, buildings, scopes] = await Promise.all([
    query.order("possible_danger", { ascending: false }).order("priority_order").order("submitted_at").order("id").range((page - 1) * size, page * size - 1).returns<RequestDetail[]>(),
    client.from("pilot_buildings").select("slot,name").order("slot"),
    role === "reviewer" ? client.from("reviewer_buildings").select("building_slot") : null,
  ]);
  const visible = buildings.data?.filter(item => role === "gm" || scopes?.data?.some(scope => scope.building_slot === item.slot)) || [];
  const rows: QueueRow[] = (result.data || []).map(({ id, description, ...request }) => ({ ...request, request_id: id, description_preview: description.slice(0, 140), total_count: result.count ?? 0 }));
  const filters = { q: search, priority, status, building, ack, date: validDate };
  const href = (next: number) => { const query = new URLSearchParams(); for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value); if (next > 1) query.set("page", String(next)); return path + (query.size ? `?${query}` : ""); };
  return <><AssessmentRefresh /><StaffHeading title={work ? "Keep the repair moving." : "Every request. One clear next step."} description={work ? "Scheduled visits, work in progress and reopened issues — connected to each repair record." : "Find a report, inspect its evidence and follow its review, visits and repair history."} action={<Link className={base.secondary} href={work ? "/gm/resolutions" : "/gm/review"}>{work ? "View resolutions" : "Open human review"} →</Link>} />
    <nav className={styles.tabs} aria-label={work ? "Work queues" : "Request shortcuts"}>
      <Link href={path} aria-current={!status && !priority && !ack ? "page" : undefined}>{work ? "All active repairs" : "All requests"}</Link>
      {(work ? choices : ["Emergency", "High", "Needs Review", pendingAssessment]).map(item => <Link key={item} href={`${path}?${work ? "status" : "priority"}=${encodeURIComponent(item)}`} aria-current={(work ? status : priority) === item ? "page" : undefined}>{item}</Link>)}
      {!work && <Link href="/gm/requests?ack=no" aria-current={ack === "no" ? "page" : undefined}>Unacknowledged</Link>}
    </nav>
    <section className={styles.panel}><h2 className="flex items-center gap-2 font-semibold mb-4"><Search size={17} aria-hidden="true" />Search & filters</h2><form action={path} className={styles.filters}>
      <label>Search<input name="q" type="search" defaultValue={search} maxLength={120} placeholder="Request ID, student, room or description" /></label>
      <label>Priority<select name="priority" defaultValue={priority}><option value="">All priorities</option>{[...priorities, pendingAssessment].map(item => <option key={item}>{item}</option>)}</select></label>
      <label>Status<select name="status" defaultValue={status}><option value="">{work ? "All active repairs" : "All statuses"}</option>{choices.map(item => <option key={item}>{item}</option>)}</select></label>
      <label>Building<select name="building" defaultValue={building}><option value="">All permitted buildings</option>{visible.map(item => <option key={item.slot} value={item.slot}>{item.name}</option>)}</select></label>
      <label>Submitted date (UTC)<input name="date" type="date" defaultValue={validDate} /></label>
      <label>Acknowledgment<select name="ack" defaultValue={ack}><option value="">Any acknowledgment</option><option value="yes">Acknowledged</option><option value="no">Unacknowledged</option></select></label>
      <div className={styles.filterActions}><Button>Apply filters</Button><Link href={path}>Clear filters</Link></div>
    </form>{(buildings.error || scopes?.error) && <p role="alert" className={styles.error}>Building filters could not be loaded.</p>}</section>
    <section className={`${styles.panel} mt-5`} id="queue"><div className={styles.panelHeader}><div><small>{work ? "FOLLOW THROUGH" : "YOUR MAINTENANCE QUEUE"}</small><h2>{work ? "Active repairs" : "Request queue"}</h2></div><span className={styles.muted}>{result.error ? "Count unavailable" : `${result.count ?? 0} matching · Page ${page}`}</span></div>
      {result.error ? <p role="alert" className={styles.error}>Requests could not be loaded. Please try again.</p> : rows.length ? <TriageList rows={rows} gm={role === "gm"} /> : <div className={styles.empty}>{work ? <Wrench size={26} aria-hidden="true" /> : <ClipboardList size={26} aria-hidden="true" />}<strong>No requests match this view.</strong><p>Try different filters or check another queue.</p><Link href={path} className={styles.back}>Reset filters →</Link></div>}
      {!result.error && <nav className={styles.pagination} aria-label={work ? "Work pages" : "Request pages"}>{page > 1 && <Link href={href(page - 1)}>← Previous</Link>}{(result.count ?? 0) > page * size && <Link href={href(page + 1)}>Next →</Link>}</nav>}
    </section><StaffConnections current={path} gm={role === "gm"} /></>;
}
