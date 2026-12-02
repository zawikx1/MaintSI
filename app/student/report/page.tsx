import Link from "next/link";
import { Camera, Clock3, MapPin } from "lucide-react";
import { RequestForm } from "@/components/request-form";
import { StudentHeading, StudentError } from "@/components/student-shell";
import { requireStudent } from "@/lib/student";
import styles from "@/components/student-shell.module.css";
export default async function ReportPage() {
  const { client, user } = await requireStudent();
  const buildings = await client.from("pilot_buildings").select("slot,name").order("slot");
  return <><StudentHeading title="Let’s take care of it." description="A clear report helps maintenance understand what needs attention." /><div className={styles.columns}><section className={styles.panel}><h2 className={styles.sectionTitle}>Report a problem</h2>{buildings.error ? <StudentError>Buildings could not be loaded. Please reload.</StudentError> : buildings.data?.length ? <RequestForm buildings={buildings.data} /> : <p className={styles.muted}>The pilot buildings are awaiting configuration. Please contact your pilot administrator.</p>}</section><aside className={styles.stack}><section className={styles.help}><h2>Before you start</h2><ul className={styles.checklist}><li><Camera size={19} aria-hidden="true" /><span>A clear photo of the issue<small>JPEG, PNG or WebP · up to 3 MB</small></span></li><li><MapPin size={19} aria-hidden="true" /><span>Your building and room<small>Help the team find the right place.</small></span></li><li><Clock3 size={19} aria-hidden="true" /><span>Your availability<small>Staff will coordinate a visit with you.</small></span></li></ul></section><section className={styles.panel}><h2 className={styles.sectionTitle}>What happens next?</h2><p className={styles.muted}>You’ll receive a request reference. Track assessment, staff review, visit proposals and repairs from My Requests.</p><Link className={styles.textLink} href="/student/requests">View my requests →</Link></section><p className={styles.safetyNote}>Immediate danger? Follow the university’s official emergency procedures. Do not wait for a maintenance response.</p></aside></div></>;
}
