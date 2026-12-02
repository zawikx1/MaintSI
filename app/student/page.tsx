import { StudentOverview } from "@/components/student-overview";
import { requireStudent, requestColumns, withStudentPriorities, type StudentRequest, type StudentUpdate, type StudentVisit } from "@/lib/student";
import { sortStudentUpdates } from "@/lib/student-updates";
export default async function StudentHome() {
  const { client, user } = await requireStudent();
  const now = new Date().toISOString();
  const [active, waiting, upcoming, reviewCount, visitCount, recent, attention, visits, reviews, notices] = await Promise.all([
    client.from("maintenance_requests").select("id", { count: "exact", head: true }).eq("student_id", user.id).neq("status", "Resolved"),
    client.from("maintenance_requests").select("id", { count: "exact", head: true }).eq("student_id", user.id).eq("status", "Awaiting Student Information"),
    client.from("maintenance_visits").select("id,maintenance_requests!inner(student_id)", { count: "exact", head: true }).eq("maintenance_requests.student_id", user.id).in("state", ["Confirmed", "Pending Confirmation"]).gte("ends_at", now),
    client.from("student_review_notifications").select("id,maintenance_requests!inner(student_id)", { count: "exact", head: true }).eq("maintenance_requests.student_id", user.id).is("read_at", null),
    client.from("visit_notifications").select("id", { count: "exact", head: true }).eq("recipient_id", user.id).is("read_at", null),
    client.from("maintenance_requests").select(requestColumns).eq("student_id", user.id).order("submitted_at", { ascending: false }).order("id").limit(3).returns<StudentRequest[]>(),
    client.from("maintenance_requests").select(requestColumns).eq("student_id", user.id).eq("status", "Awaiting Student Information").order("submitted_at", { ascending: false }).limit(3).returns<StudentRequest[]>(),
    client.from("maintenance_visits").select("id,request_id,starts_at,ends_at,state,message,maintenance_requests!inner(student_id,description,building_name,room)").eq("maintenance_requests.student_id", user.id).in("state", ["Confirmed", "Pending Confirmation"]).gte("ends_at", now).order("starts_at").limit(2).returns<StudentVisit[]>(),
    client.from("student_review_notifications").select("id,request_id,message,created_at,read_at,maintenance_requests!inner(student_id)").eq("maintenance_requests.student_id", user.id).order("created_at", { ascending: false }).limit(3),
    client.from("visit_notifications").select("id,request_id,message,created_at,read_at,work_event_id").eq("recipient_id", user.id).order("created_at", { ascending: false }).limit(3),
  ]);
  const requests = await withStudentPriorities(client, recent.data || []);
  const updates: StudentUpdate[] = sortStudentUpdates([
    ...(reviews.data || []).map(r => ({ ...r, category: "review" as const })),
    ...(notices.data || []).map(r => ({ ...r, category: r.work_event_id ? "work" as const : "visit" as const })),
  ]).slice(0, 3);
  return <><StudentOverview data={{
    active: active.error ? null : active.count, waiting: waiting.error ? null : waiting.count,
    upcoming: upcoming.error ? null : upcoming.count,
    unread: reviewCount.error || visitCount.error ? null : (reviewCount.count || 0) + (visitCount.count || 0),
    requests: requests.rows, attention: attention.data || [], visits: visits.data || [], updates,
    requestError: !!recent.error, prioritiesError: requests.error, attentionError: !!attention.error,
    visitsError: !!visits.error, updatesError: !!reviews.error || !!notices.error,
  }} /></>;
}
