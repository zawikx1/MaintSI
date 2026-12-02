"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, CalendarDays, CircleUserRound, ClipboardList, House, Plus } from "lucide-react";
import styles from "./student-shell.module.css";
const items = [
  { href: "/student", label: "Overview", icon: House },
  { href: "/student/report", label: "Report a problem", icon: Plus },
  { href: "/student/requests", label: "My requests", icon: ClipboardList },
  { href: "/student/visits", label: "Visits", icon: CalendarDays },
  { href: "/student/updates", label: "Updates", icon: Bell },
  { href: "/student/account", label: "Account", icon: CircleUserRound },
];
export function StudentNav({ activePath }: { activePath?: string }) {
  const pathname = usePathname();
  const path = activePath || pathname;
  return <nav className={styles.nav} aria-label="Student workspace">{items.map(({ href, label, icon: Icon }) => {
    const current = href === "/student/requests" ? path.startsWith("/requests/") || path === href : path === href;
    return <Link key={href} href={href} aria-current={current ? "page" : undefined}><Icon size={18} aria-hidden="true" /><span>{label}</span></Link>;
  })}</nav>;
}
