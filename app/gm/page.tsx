import { redirect } from "next/navigation";
import { AssessmentRefresh } from "@/components/assessment-refresh";
import { StaffOverview } from "@/components/staff-overview";
import { StaffLegacyDashboard } from "@/components/staff-legacy-links";
import { staffWorkspace } from "@/lib/staff-workspace";
import { legacyStaffDashboard } from "@/lib/staff-links";
import type { RequestCounts, RequestDetail } from "@/lib/requests";

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const legacy = legacyStaffDashboard(params);
  if (legacy) redirect(legacy);
  const { client, role, evaluator, evaluationError } = await staffWorkspace();
  const now = new Date().toISOString();
  const columns = "id,description,building_name,room,status,possible_danger,acknowledged_at,submitted_at,priority";
  const [counts, upcoming, activeAlerts, work, recent, attention, visits, changes] = await Promise.all([
    client.rpc("gm_request_counts").single<RequestCounts>(),
    client.from("gm_visit_schedule").select("id", { head: true, count: "exact" }).eq("state", "Confirmed").gte("ends_at", now),
    role === "gm" ? client.from("emergency_alerts").select("id", { head: true, count: "exact" }).is("resolved_at", null) : null,
    client.from("gm_requests").select("id", { head: true, count: "exact" }).eq("status", "In Progress"),
    client.from("gm_requests").select(columns).order("submitted_at", { ascending: false }).order("id").limit(4).returns<RequestDetail[]>(),
    client.from("gm_requests").select(columns).neq("status", "Resolved").or("possible_danger.eq.true,status.eq.Awaiting Human Review,status.eq.Reopened,acknowledged_at.is.null").order("possible_danger", { ascending: false }).order("submitted_at").order("id").limit(6).returns<RequestDetail[]>(),
    client.from("gm_visit_schedule").select("id,request_id,building_name,room,starts_at,ends_at,state").in("state", ["Confirmed", "Pending Confirmation"]).gte("ends_at", now).order("starts_at").order("id").limit(3),
    client.from("gm_visit_schedule").select("id,request_id,building_name,room,starts_at,ends_at,state").eq("state", "Change Requested").order("starts_at").order("id").limit(3),
  ]);
  return <><StaffLegacyDashboard /><AssessmentRefresh /><StaffOverview gm={role === "gm"} evaluator={evaluator} data={{
    counts: counts.error ? null : counts.data, activeAlerts: activeAlerts?.error ? null : activeAlerts?.count ?? null,
    upcoming: upcoming.error ? null : upcoming.count, work: work.error ? null : work.count,
    requests: recent.data || [], attention: attention.data || [], visits: visits.data || [], changes: changes.data || [],
    errors: { requests: !!recent.error, attention: !!attention.error, visits: !!visits.error, changes: !!changes.error, evaluation: evaluationError },
  }} /></>;
}
