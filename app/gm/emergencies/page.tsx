import { notFound } from "next/navigation";
import { StaffHeading, StaffConnections } from "@/components/staff-shell";
import { EmergencyDashboard } from "@/components/emergency-dashboard";
import { AssessmentRefresh } from "@/components/assessment-refresh";
import { requireStaff } from "@/lib/staff";
export default async function Emergencies({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, role } = await requireStaff();
  if (role !== "gm") notFound();
  return <><AssessmentRefresh /><StaffHeading title="Safety deserves your attention." description="Review emergency alerts, verify the reported evidence, and follow acknowledgment and escalation history." eyebrow="SAFETY & RESPONSE" /><EmergencyDashboard client={client} params={await searchParams} /><StaffConnections current="/gm/emergencies" gm /></>;
}
