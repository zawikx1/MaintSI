import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, Bell, LogOut, Wrench } from "lucide-react";
import { StudentNav } from "@/components/student-nav";
import styles from "./student-shell.module.css";

export function StudentShell({ email, children, activePath }: { email?: string | null; children: ReactNode; activePath?: string }) {
  const logo = process.env.MAINTSI_BRAND_MARK?.trim() || "/brand/maintsi-logo.png";
  return <div className={styles.shell}>
    <a href="#main-content" className="skip-link">Skip to main content</a>
    <aside className={styles.sidebar}>
      <Link href="/student" className={styles.brand} aria-label="MaintSI student overview"><img src={logo} alt="MaintSI" /><span>YOUR RESIDENCE WORKSPACE</span></Link>
      <p className={styles.navLabel}>MY CAMPUS</p><StudentNav activePath={activePath} />
      <div className={styles.university}><img src="/brand/aui-logo.png" width={82} height={53} alt="Al Akhawayn University" /><p>General Maintenance</p><span>A little care. A better campus.</span></div>
      <form action="/api/auth" method="post" className={styles.signOut}><input type="hidden" name="action" value="logout" /><button type="submit"><LogOut size={17} aria-hidden="true" /> Sign out</button></form>
    </aside>
    <div className={styles.workspace}>
      <header className={styles.topbar}><div><span>MAINTSI</span><strong>Student workspace</strong></div><div className={styles.topbarRight}><Link href="/student/updates" aria-label="Open your updates"><Bell size={19} aria-hidden="true" /></Link><span className={styles.avatar} aria-hidden="true">{email?.[0]?.toUpperCase() || "S"}</span><span className={styles.accountEmail}>{email || "Student account"}<small>Student</small></span></div></header>
      <main id="main-content" className={styles.main}>{children}</main>
      <footer className={styles.footer}><span>Al Akhawayn University · General Maintenance</span><Link href="/student/account">Your account <ArrowRight size={13} aria-hidden="true" /></Link></footer>
    </div>
  </div>;
}
export function StudentHeading({ eyebrow = "YOUR CAMPUS, CONNECTED", title, description, action }: { eyebrow?: string; title: string; description?: string; action?: ReactNode }) {
  return <div className={styles.heading}><div><p>{eyebrow}</p><h1>{title}</h1>{description && <span>{description}</span>}</div>{action}</div>;
}
export function StudentEmpty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className={styles.empty}><Wrench size={23} aria-hidden="true" /><h3>{title}</h3>{children && <div>{children}</div>}</div>;
}
export function StudentError({ children = "Some information could not be loaded. Please reload to try again." }: { children?: ReactNode }) {
  return <p role="alert" className={styles.error}>{children}</p>;
}
