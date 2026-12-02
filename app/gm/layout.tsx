import { StaffShell } from "@/components/staff-shell";
import { staffWorkspace } from "@/lib/staff-workspace";
export const dynamic = "force-dynamic";
export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const { role, user, evaluator } = await staffWorkspace();
  return <StaffShell email={user.email} gm={role === "gm"} evaluator={evaluator}>{children}</StaffShell>;
}
