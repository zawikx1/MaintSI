import { StudentRequestPage } from "@/components/student-request-page";
export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  return <StudentRequestPage id={(await params).id} />;
}
