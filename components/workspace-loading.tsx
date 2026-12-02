import styles from "./workspace-loading.module.css";

/** No private data, timers, artificial delay, or extra network requests. */
export function WorkspaceLoading({ compact = false }: { compact?: boolean }) {
  return <div className={styles.loading} role="status" aria-label="Loading page" aria-busy="true">
    <span className={styles.srOnly}>Loading page</span>
    <div aria-hidden="true">
      <div className={`${styles.bar} ${styles.eyebrow}`} />
      <div className={`${styles.bar} ${styles.title}`} />
      <div className={`${styles.bar} ${styles.subtitle}`} />
      {!compact && <div className={styles.metrics}>{[0, 1, 2, 3].map(i => <div className={styles.card} key={i}><div className={`${styles.bar} ${styles.icon}`} /><div className={styles.bar} /></div>)}</div>}
      <div className={styles.columns}>{[0, 1].map(i => <div className={styles.panel} key={i}><div className={`${styles.bar} ${styles.panelTitle}`} />{[0, 1, 2].map(j => <div className={styles.row} key={j}><div className={styles.bar} /><div className={`${styles.bar} ${styles.short}`} /></div>)}</div>)}</div>
    </div>
  </div>;
}

export function PageLoading() {
  return <div className={styles.page}><div className={styles.brand}>MaintSI<span>AUI · General Maintenance</span></div><WorkspaceLoading compact /></div>;
}
