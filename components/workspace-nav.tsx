"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, ClipboardList, ShieldAlert, CalendarDays, ClipboardCheck, BarChart3, FlaskConical, Wrench, CircleUserRound } from "lucide-react";
import styles from "./staff-shell.module.css";
export function WorkspaceNav({ gm, evaluator, activePath }: { gm: boolean; evaluator: boolean; activePath?: string }) {
  const pathname = usePathname();
  const path = activePath || pathname;
  const groups = [
    { label: "MY WORKSPACE", items: [{ label: "Overview", href: "/gm", icon: LayoutDashboard }, { label: "Requests", href: "/gm/requests", icon: ClipboardList }, { label: "Human review", href: "/gm/review", icon: ClipboardCheck }, ...(gm ? [{ label: "Emergency alerts", href: "/gm/emergencies", icon: ShieldAlert }] : []), { label: "Visits", href: "/gm/visits", icon: CalendarDays }] },
    { label: "FOLLOW THROUGH", items: [{ label: "Work & repairs", href: "/gm/work", icon: Wrench }, { label: "Resolutions", href: "/gm/resolutions", icon: ClipboardCheck }, ...(gm ? [{ label: "Reports", href: "/gm/operations", icon: BarChart3 }] : []), ...(evaluator ? [{ label: "AI evaluation", href: "/gm/evaluation", icon: FlaskConical }] : []), { label: "Account", href: "/gm/account", icon: CircleUserRound }] },
  ];
  const isDetail = /^\/gm\/[0-9a-f-]{36}(\/|$)/i.test(path);
  return <nav aria-label="Maintenance workspace" className={styles.navGroups}>{groups.map(group => <div key={group.label}><p>{group.label}</p><div className={styles.navItems}>{group.items.map(({ label, href, icon: Icon }) => <Link key={href} href={href} aria-current={path === href || href === "/gm/requests" && isDetail ? "page" : undefined}><Icon size={17} aria-hidden="true" /><span>{label}</span></Link>)}</div></div>)}</nav>;
}
