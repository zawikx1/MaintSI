import { StaffRequestPage } from "@/components/staff-request-page";
export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <StaffRequestPage id={id} />; }
