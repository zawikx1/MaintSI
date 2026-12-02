import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/staff";
import { requestIdPattern, type RequestDetail } from "@/lib/requests";

export const staffWorkspace = cache(async () => {
  const session = await requireStaff();
  const permission = session.role === "gm" ? await session.client.from("pilot_evaluators").select("user_id").maybeSingle() : null;
  return { ...session, evaluator: !!permission?.data && !permission.error, evaluationError: !!permission?.error };
});
export const getStaffRequest = cache(async (id: string) => {
  if (!requestIdPattern.test(id)) notFound();
  const session = await requireStaff();
  const record = await session.client.from("gm_requests").select("*").eq("id", id).maybeSingle<RequestDetail>();
  if (record.error) throw new Error("Request could not be loaded. Please try again.");
  if (!record.data) notFound();
  return { ...session, request: record.data };
});
