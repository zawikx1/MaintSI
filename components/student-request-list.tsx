import Link from "next/link";
import { ArrowUpRight, MapPin } from "lucide-react";
import { PriorityBadge } from "@/components/priority-badge";
import { campusTime } from "@/lib/format";
import { nextStep } from "@/lib/ui-copy";
import { studentRequestLink } from "@/lib/student-links";
import type { StudentRequest } from "@/lib/student";
import styles from "./student-shell.module.css";
export function StudentRequestList({ rows, prioritiesUnavailable = false }: { rows: StudentRequest[]; prioritiesUnavailable?: boolean }) {
  return <ul className={styles.requestList}>{rows.map(row => <li key={row.id} className={styles.requestCard}>
    <div className={styles.requestTop}><span><MapPin size={13} aria-hidden="true" /> {row.building_name} · Room {row.room}</span><span className={styles.status} data-resolved={row.status === "Resolved"}>{row.status}</span></div>
    <h3><Link href={studentRequestLink(row.id)}>{row.description.slice(0, 130)}{row.description.length > 130 ? "…" : ""}<ArrowUpRight size={17} aria-hidden="true" /></Link></h3>
    <div className={styles.requestMeta}>{prioritiesUnavailable ? <span>Priority unavailable</span> : <PriorityBadge priority={row.priority ?? null} />}<span>{campusTime(row.submitted_at)}</span><span>#{row.id.slice(0, 8)}</span></div>
    {row.possible_danger && <p className={styles.danger}>Possible immediate danger. Follow the university’s official emergency procedures.</p>}
    <p className={styles.nextStep}>{nextStep[row.status]}</p>
    <div className={styles.cardLinks}><Link href={studentRequestLink(row.id)}>View request <ArrowUpRight size={13} aria-hidden="true" /></Link>{row.status === "Awaiting Student Information" && <Link href={studentRequestLink(row.id, "review")}>Answer clarification</Link>}{row.status === "Scheduled" && <Link href={studentRequestLink(row.id, "visits")}>View visit window</Link>}{row.status === "In Progress" && <Link href={studentRequestLink(row.id, "progress")}>Follow the repair</Link>}{row.status === "Resolved" && <Link href={studentRequestLink(row.id, "progress")}>Review resolution</Link>}</div>
  </li>)}</ul>;
}
