import Link from "next/link";
import { ArrowLeft, FileText, ClipboardCheck, CalendarDays, Wrench, History, ShieldAlert } from "lucide-react";
import { AcknowledgeButton } from "@/components/acknowledge-button";
import { PriorityBadge } from "@/components/priority-badge";
import { staffRequestLink, type StaffSection } from "@/lib/staff-links";
import type { RequestDetail } from "@/lib/requests";
import styles from "./staff-shell.module.css";
export function StaffRequestHeader({ request, section, gm }: { request: RequestDetail; section: StaffSection; gm: boolean }) {
  const tabs: { section: StaffSection; label: string; icon: typeof FileText }[] = [{ section: "overview", label: "Report & assessment", icon: FileText }, { section: "review", label: "Human review", icon: ClipboardCheck }, ...(gm ? [{ section: "safety" as const, label: "Safety & alerts", icon: ShieldAlert }] : []), { section: "visits", label: "Visits", icon: CalendarDays }, { section: "progress", label: "Repair progress", icon: Wrench }, { section: "history", label: "History", icon: History }];
  return <><Link href="/gm/requests" className={styles.back}><ArrowLeft size={15} aria-hidden="true" />All requests</Link><div className={styles.requestHeader}><div><small>REQUEST · {request.id}</small><h1>{request.description.slice(0, 120)}</h1><p>{request.building_name} · Room {request.room}</p><div className="flex flex-wrap gap-3 items-center mt-3"><PriorityBadge priority={request.priority} /><span className={styles.muted}>{request.status}</span><span className={styles.muted}>{request.acknowledged_at ? "Acknowledged" : "Unacknowledged"}</span></div></div>{gm && !request.acknowledged_at && <AcknowledgeButton id={request.id} />}</div>
    {request.possible_danger && <p role="status" className={styles.error}>Possible immediate danger was flagged for this request. Verify the report and follow the approved procedure. {gm && section !== "safety" && <Link className="font-semibold underline" href={staffRequestLink(request.id, "safety")}>Open safety & alerts →</Link>}</p>}
    <nav className={styles.tabs} aria-label="Staff request sections">{tabs.map(({ section: item, label, icon: Icon }) => <Link key={item} href={staffRequestLink(request.id, item)} aria-current={section === item ? "page" : undefined}><Icon size={15} aria-hidden="true" />{label}</Link>)}</nav></>;
}
