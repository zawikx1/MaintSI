import { StudentShell } from "@/components/student-shell";
import { WorkspaceLoading } from "@/components/workspace-loading";

export default function RequestLoading() {
  return <StudentShell><WorkspaceLoading compact /></StudentShell>;
}
