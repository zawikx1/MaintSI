import Link from "next/link";
import { ArrowUpRight, Bell, CalendarDays, MessagesSquare, Wrench } from "lucide-react";
import { campusTime } from "@/lib/format";
import { studentUpdateLink } from "@/lib/student-links";
import type { StudentUpdate } from "@/lib/student";
import styles from "./student-shell.module.css";
export function StudentUpdatesList({ rows, allowMarkRead = false }: { rows: StudentUpdate[]; allowMarkRead?: boolean }) {
  return <ul className={styles.updatesList}>{rows.map(row => {
    const Icon = row.category === "review" ? MessagesSquare : row.category === "visit" ? CalendarDays : Wrench;
    return <li key={`${row.category}-${row.id}`} className={styles.update} data-unread={!row.read_at}><span className={styles.updateIcon}><Icon size={18} aria-hidden="true" /></span><div><div className={styles.updateHeading}><span>{row.category === "review" ? "Clarification & review" : row.category === "visit" ? "Visit update" : "Maintenance update"}</span>{!row.read_at && <strong><Bell size={10} aria-hidden="true" /> Unread</strong>}</div><Link href={studentUpdateLink(row)}>{row.message}<ArrowUpRight size={14} aria-hidden="true" /></Link><p>{campusTime(row.created_at)} · #{row.request_id.slice(0, 8)}</p>{allowMarkRead && !row.read_at && <form method="post" action="/api/student/updates/read" className={styles.readForm}><input type="hidden" name="request" value={row.request_id} /><input type="hidden" name="category" value={row.category} /><button type="submit">Mark this request’s {row.category === "review" ? "review" : row.category === "work" ? "maintenance" : "visit"} updates as read</button></form>}</div></li>;
  })}</ul>;
}
