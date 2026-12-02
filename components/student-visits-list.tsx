import Link from "next/link";
import { ArrowUpRight, CalendarDays, MapPin } from "lucide-react";
import { campusTime } from "@/lib/format";
import { studentRequestLink } from "@/lib/student-links";
import type { StudentVisit } from "@/lib/student";
import styles from "./student-shell.module.css";
export function StudentVisitsList({ rows }: { rows: StudentVisit[] }) {
  return <ul className={styles.visitList}>{rows.map(v => {
    const req = Array.isArray(v.maintenance_requests) ? v.maintenance_requests[0] : v.maintenance_requests;
    return <li key={v.id} className={styles.visitCard}><span className={styles.visitIcon}><CalendarDays size={21} aria-hidden="true" /></span><div><span className={styles.status}>{v.state}</span><h3>{campusTime(v.starts_at)} – {campusTime(v.ends_at)}</h3><p><MapPin size={12} aria-hidden="true" /> {req ? `${req.building_name} · Room ${req.room}` : "Open request for location"}</p><p>{req?.description.slice(0, 100)}</p>{v.message && <p>{v.message}</p>}<Link href={studentRequestLink(v.request_id, "visits")}>{v.state === "Pending Confirmation" ? "Confirm or request another time" : "View visit details"} <ArrowUpRight size={13} aria-hidden="true" /></Link></div></li>;
  })}</ul>;
}
