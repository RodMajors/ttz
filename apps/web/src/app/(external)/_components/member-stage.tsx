import type { ReactNode } from "react";
import styles from "./member-stage.module.css";

export function MemberStage({ label, title, children }: { label: string; title: string; children: ReactNode }) {
  return (
    <main className={styles.stage}>
      <div className={styles.content}>
        <div className={styles.label}>{label}</div>
        <h1 className={styles.title} key={title}>
          {title}
        </h1>
        {children}
      </div>
    </main>
  );
}
