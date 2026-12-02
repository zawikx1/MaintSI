import type { ReactNode } from "react";
import { StudentShell } from "@/components/student-shell";
import { requireStudent } from "@/lib/student";

export const dynamic = "force-dynamic";

export default async function StudentLayout({ children }: { children: ReactNode }) {
  const { user } = await requireStudent();
  return <StudentShell email={user.email}>{children}</StudentShell>;
}
