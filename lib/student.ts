import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { sessionClient } from "@/lib/supabase";
import { requestIdPattern, type Priority, type RequestStatus, type AssessmentState } from "@/lib/requests";

export const requireStudent = cache(async () => {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_PUBLISHABLE_KEY) redirect("/");
  const client = await sessionClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect("/");
  const member = await client.from("memberships").select("role").eq("user_id", user.id).maybeSingle();
  if (member.error) throw new Error("Student access could not be verified. Please reload.");
  if (member.data?.role === "gm" || member.data?.role === "reviewer") redirect("/gm");
  if (member.data?.role !== "student") redirect("/");
  return { client, user };
});
export type StudentSession = Awaited<ReturnType<typeof requireStudent>>;
export type StudentRequest = {
  id: string; description: string; building_name: string; room: string; availability: string;
  submitted_at: string; status: RequestStatus; possible_danger: boolean; assessment_state: AssessmentState;
  priority?: Priority | null;
};
export const requestColumns = "id,description,building_name,room,availability,submitted_at,status,possible_danger,assessment_state";
export async function withStudentPriorities(client: StudentSession["client"], rows: StudentRequest[]) {
  if (!rows.length) return { rows, error: false };
  const assessment = await client.from("student_request_assessment").select("id,priority").in("id", rows.map(r => r.id));
  return { rows: rows.map(row => ({ ...row, priority: assessment.data?.find(a => a.id === row.id)?.priority as Priority | null | undefined })), error: !!assessment.error };
}
export const getStudentRequest = cache(async (id: string) => {
  if (!requestIdPattern.test(id)) notFound();
  const session = await requireStudent();
  const record = await session.client.from("maintenance_requests").select(requestColumns)
    .eq("id", id).eq("student_id", session.user.id).maybeSingle<StudentRequest>();
  if (record.error) throw new Error("Your request could not be loaded. Please reload.");
  if (!record.data) notFound();
  return { ...session, request: record.data };
});
export type StudentVisit = {
  id: string; request_id: string; starts_at: string; ends_at: string; state: string; message?: string | null;
  maintenance_requests: { description: string; building_name: string; room: string } | { description: string; building_name: string; room: string }[] | null;
};
export function visitRequest(visit: StudentVisit) {
  return Array.isArray(visit.maintenance_requests) ? visit.maintenance_requests[0] : visit.maintenance_requests;
}
export type StudentUpdate = {
  id: string; request_id: string; message: string; created_at: string; read_at: string | null;
  category: "review" | "visit" | "work";
};
export function pageNumber(value?: string) { return Math.max(1, Math.min(10000, Number.parseInt(value || "1", 10) || 1)); }
