import Link from "next/link";
import { ArrowLeft, CalendarDays, ClipboardList, History, MessagesSquare, Wrench } from "lucide-react";
import { PriorityBadge } from "@/components/priority-badge";
import { nextStep } from "@/lib/ui-copy";
import { studentRequestLink, type StudentSection } from "@/lib/student-links";
import type { StudentRequest } from "@/lib/student";
import styles from "./student-shell.module.css";
export function StudentRequestHeader({ request, section, assessmentError }: { request: StudentRequest; section: StudentSection; assessmentError?: boolean }) {
  const tabs = [
    { section: "overview" as const, label: "Report & status", icon: ClipboardList },
    { section: "visits" as const, label: "Visits", icon: CalendarDays },
    { section: "progress" as const, label: "Progress & resolution", icon: Wrench },
    { section: "review" as const, label: "Clarification", icon: MessagesSquare },
    { section: "history" as const, label: "History", icon: History },
  ];
  return <><Link href="/student/requests" className={styles.back}><ArrowLeft size={15} aria-hidden="true" /> My requests</Link><div className={styles.requestHeading}><p>REQUEST #{request.id.slice(0, 8)} · {request.building_name} · Room {request.room}</p><h1>{request.description.slice(0, 110)}{request.description.length > 110 ? "…" : ""}</h1><div className={styles.requestMeta}><span className={styles.status}>{request.status}</span>{assessmentError ? <span>Priority unavailable</span> : <PriorityBadge priority={request.priority ?? null} />}</div></div><section className={styles.nextAction} aria-label="What happens next"><strong>Your next step</strong><p>{nextStep[request.status]}</p>{request.status === "Awaiting Student Information" && section !== "review" && <Link href={studentRequestLink(request.id, "review")}>Answer clarification →</Link>}{request.status === "Scheduled" && section !== "visits" && <Link href={studentRequestLink(request.id, "visits")}>View visit window →</Link>}{request.status === "In Progress" && section !== "progress" && <Link href={studentRequestLink(request.id, "progress")}>Follow the repair →</Link>}{request.status === "Resolved" && section !== "progress" && <Link href={studentRequestLink(request.id, "progress")}>Review the repair →</Link>}</section><nav className={styles.tabs} aria-label="Request sections">{tabs.map(({ section: item, label, icon: Icon }) => <Link key={item} href={studentRequestLink(request.id, item)} id={section === "overview" ? ({ visits: "visits", progress: "maintenance-work", review: "request-review" } as Record<string, string>)[item] : undefined} aria-current={section === item ? "page" : undefined}><Icon size={15} aria-hidden="true" />{label}</Link>)}</nav></>;
}
