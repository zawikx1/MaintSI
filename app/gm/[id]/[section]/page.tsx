import { notFound } from "next/navigation";
import { StaffRequestPage } from "@/components/staff-request-page";
import { staffSections, type StaffSection } from "@/lib/staff-links";
export default async function RequestSection({ params }: { params: Promise<{ id: string; section: string }> }) {
  const { id, section } = await params;
  if (!staffSections.includes(section as StaffSection) || section === "overview") notFound();
  return <StaffRequestPage id={id} section={section as StaffSection} />;
}
