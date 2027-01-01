import type { ReactNode } from "react";
import styles from "./_components/twilight.module.css";

export default function ExternalTemplate({ children }: { children: ReactNode }) {
  return <div className={styles.arrival}>{children}</div>;
}
