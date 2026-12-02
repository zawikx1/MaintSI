import { pendingAssessment, type Priority } from "@/lib/requests";

const colors: Record<Priority, string> = {
  Emergency: "bg-red-100 text-red-900",
  High: "bg-amber-100 text-amber-900",
  Normal: "bg-blue-100 text-blue-900",
  "Needs Review": "bg-purple-100 text-purple-900",
};

export function PriorityBadge({ priority }: { priority: Priority | null }) {
  return <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${priority ? colors[priority] : "bg-slate-100 text-slate-700"}`}>
    {priority ?? pendingAssessment}
  </span>;
}
