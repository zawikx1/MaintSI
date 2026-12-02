import { notFound } from "next/navigation";
import { StudentRequestPage } from "@/components/student-request-page";
import { studentSections, type StudentSection } from "@/lib/student-links";
export default async function RequestSection({ params }: { params: Promise<{ id: string; section: string }> }) {
  const { id, section } = await params;
  if (section === "overview" || !studentSections.includes(section as StudentSection)) notFound();
  return <StudentRequestPage id={id} section={section as StudentSection} />;
}
