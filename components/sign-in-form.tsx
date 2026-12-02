"use client";

import { useState } from "react";
import { ArrowRight, CircleAlert, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import styles from "./auth-page.module.css";

export function SignInForm({ invalid = false }: { invalid?: boolean }) {
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  return <form action="/api/auth" method="post" className={styles.form} aria-label="Sign in"
    aria-busy={pending} onSubmit={() => setPending(true)}>
    {invalid && <div id="sign-in-error" role="alert" className={styles.error}><CircleAlert size={18} aria-hidden="true" /><p>We couldn’t sign you in. Check your email and password, then try again.</p></div>}
    <label htmlFor="sign-in-email">Email address</label>
    <div className={styles.inputWrap}><Mail size={18} aria-hidden="true" /><input id="sign-in-email" name="email" type="email" placeholder="Your account email" autoComplete="username" autoCapitalize="none" spellCheck={false} required aria-invalid={invalid || undefined} aria-describedby={invalid ? "sign-in-error" : undefined} /></div>
    <label htmlFor="sign-in-password">Password</label>
    <div className={styles.inputWrap}><LockKeyhole size={18} aria-hidden="true" /><input id="sign-in-password" name="password" type={visible ? "text" : "password"} placeholder="Enter your password" autoComplete="current-password" required aria-invalid={invalid || undefined} aria-describedby={invalid ? "sign-in-error" : undefined} />
      <button type="button" className={styles.reveal} aria-label={visible ? "Hide password" : "Show password"} aria-pressed={visible} aria-controls="sign-in-password" onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button>
    </div>
    <button type="submit" disabled={pending} className={styles.submit}><span>{pending ? "Signing you in…" : "Sign in to MaintSI"}</span><ArrowRight size={19} aria-hidden="true" /></button>
    <p className={styles.formFootnote}>Your account opens the workspace assigned to you.</p>
  </form>;
}
