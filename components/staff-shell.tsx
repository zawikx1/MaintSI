import Link from "next/link";
import { ArrowRight, LogOut, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { WorkspaceNav } from "@/components/workspace-nav";
import base from "./student-shell.module.css";
import styles from "./staff-shell.module.css";

export function StaffShell({ email, gm, evaluator, children, activePath }: { email?: string | null; gm: boolean; evaluator: boolean; children: ReactNode; activePath?: string }) {
  const logo = process.env.MAINTSI_BRAND_MARK?.trim() || "/brand/maintsi-logo.png";
  return <div className={`${base.shell} ${styles.staff}`}>
    <a href="#main-content" className="skip-link">Skip to main content</a>
    <aside className={base.sidebar}>
      <Link href="/gm" className={base.brand} aria-label="MaintSI staff overview"><img src={logo} alt="MaintSI" /><span>YOUR MAINTENANCE WORKSPACE</span></Link>
      <WorkspaceNav gm={gm} evaluator={evaluator} activePath={activePath} />
      <div className={`${base.university} ${styles.university}`}><img src="/brand/aui-logo.png" width={82} height={53} alt="Al Akhawayn University" /><p>General Maintenance</p><span>A little care. A better campus.</span></div>
      <form action="/api/auth" method="post" className={base.signOut}><input type="hidden" name="action" value="logout" /><button type="submit"><LogOut size={17} aria-hidden="true" /> Sign out</button></form>
    </aside>
    <div className={base.workspace}>
      <header className={base.topbar}><div><span>MAINTSI · GENERAL MAINTENANCE</span><strong>{gm ? "Staff workspace" : "Building reviewer workspace"}</strong></div><div className={base.topbarRight}><span className={styles.role}><ShieldCheck size={14} aria-hidden="true" />{gm ? "GM staff" : "Read-only reviewer"}</span><Link href="/gm/account" aria-label="Open staff account"><span className={base.avatar}>{email?.[0]?.toUpperCase() || "G"}</span></Link><span className={base.accountEmail}>{email || "Staff account"}<small>Al Akhawayn University</small></span></div></header>
      <main id="main-content" className={`${base.main} ${styles.main}`}>{children}</main>
      <footer className={base.footer}><span>Al Akhawayn University · General Maintenance</span><Link href="/gm/account">Your account <ArrowRight size={13} aria-hidden="true" /></Link></footer>
    </div>
  </div>;
}
export function StaffHeading({ title, description, eyebrow = "CARE FOR CAMPUS", action }: { title: string; description: string; eyebrow?: string; action?: ReactNode }) {
  return <div className={`${base.heading} ${styles.heading}`}><div><p>{eyebrow}</p><h1>{title}</h1><span>{description}</span></div>{action}</div>;
}
export function StaffConnections({ current, gm = false, evaluator = false }: { current: string; gm?: boolean; evaluator?: boolean }) {
  const links = [["/gm/requests", "Requests"], ["/gm/review", "Human review"], ["/gm/visits", "Visits"], ["/gm/work", "Work & repairs"], ["/gm/resolutions", "Resolutions"], ...(gm ? [["/gm/emergencies", "Emergency alerts"], ["/gm/operations", "Reports"]] : []), ...(evaluator ? [["/gm/evaluation", "AI evaluation"]] : [])];
  return <nav className={styles.connections} aria-label="Related staff tools"><span>KEEP THINGS MOVING</span>{links.filter(([href]) => href !== current).map(([href, label]) => <Link href={href} key={href}>{label} <ArrowRight size={12} aria-hidden="true" /></Link>)}</nav>;
}
