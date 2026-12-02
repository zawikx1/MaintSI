import { StaffRequests } from "@/components/staff-requests";
export default async function Work({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) { return <StaffRequests params={await searchParams} work />; }
