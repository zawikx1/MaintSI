import { ArrowUpRight, Camera, ClipboardCheck, MessagesSquare } from "lucide-react";
import { SignInForm } from "@/components/sign-in-form";
import styles from "./auth-page.module.css";

export function AuthPage({ invalid = false }: { invalid?: boolean }) {
  const logo = process.env.MAINTSI_BRAND_MARK?.trim() || "/brand/maintsi-logo.png";
  return <div className={styles.page}>
    <a className="skip-link" href="#main-content">Skip to sign in</a>
    <header className={styles.header}>
      <a href="/" className={styles.identity} aria-label="MaintSI home">
        <span className={styles.logoFrame}><img src={logo} alt="MaintSI" className={styles.logo} /></span>
        <span className={styles.identityDivider} aria-hidden="true" />
        <span className={styles.department}><strong>General Maintenance</strong><span>Al Akhawayn University</span></span>
      </a>
      <span className={styles.headerNote}>A little care. A better campus.</span>
    </header>

    <main id="main-content" className={styles.main}>
      <section className={styles.story} aria-labelledby="auth-story-title">
        <div className={styles.storyGrid} aria-hidden="true" />
        <div className={styles.storyTop}>
          <span className={styles.eyebrow}><span /> RESIDENCE LIFE, CARED FOR</span>
          <img src="/brand/aui-logo.png" alt="Al Akhawayn University" className={styles.universityLogo} width={84} height={55} />
        </div>
        <div className={styles.storyCopy}>
          <h1 id="auth-story-title">Your campus.<br />Your home.<br /><em>Our care.</em></h1>
          <p>A simpler way to connect with General Maintenance. Report what needs attention and follow every step.</p>
        </div>
        <div className={styles.steps}>
          <div><span className={styles.stepIcon}><Camera size={19} aria-hidden="true" /></span><span><strong>See it. Report it.</strong><small>Share a photo and tell us what happened.</small></span><span className={styles.stepNumber}>01</span></div>
          <div><span className={styles.stepIcon}><MessagesSquare size={19} aria-hidden="true" /></span><span><strong>Stay in the loop.</strong><small>Keep your updates and conversations together.</small></span><span className={styles.stepNumber}>02</span></div>
          <div><span className={styles.stepIcon}><ClipboardCheck size={19} aria-hidden="true" /></span><span><strong>Follow it through.</strong><small>Track visits, repairs and resolution.</small></span><span className={styles.stepNumber}>03</span></div>
        </div>
        <div className={styles.storyFooter}><span>MAINTSI · AUI MAINTENANCE ASSISTANT</span><ArrowUpRight size={20} aria-hidden="true" /></div>
      </section>

      <section className={styles.signIn} aria-labelledby="sign-in-heading">
        <div className={styles.formContent}>
          <span className={styles.portalLabel}>YOUR RESIDENCE PORTAL</span>
          <h2 id="sign-in-heading">Welcome back<span>.</span></h2>
          <p className={styles.intro}>Good to see you. Sign in to take care of what matters.</p>
          <SignInForm invalid={invalid} />
          <div className={styles.accessNote}><span className={styles.accessRule} /><p><strong>New to MaintSI?</strong><br />Use the account provided for the residence maintenance pilot. Need access? Contact your pilot administrator.</p></div>
          <div className={styles.audience}><span>Students</span><span aria-hidden="true">·</span><span>Maintenance staff</span><span aria-hidden="true">·</span><span>One connected campus</span></div>
        </div>
      </section>
    </main>
    <footer className={styles.footer}><span>Al Akhawayn University · Ifrane</span><span>Built around the place you call home.</span></footer>
  </div>;
}
