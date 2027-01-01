"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { Landscape } from "./landscape";
import { SigilMark } from "./sigil-mark";
import styles from "./twilight.module.css";

function Prelude() {
  const [ready, setReady] = useState(false);
  const [finished, setFinished] = useState(false);
  useEffect(() => {
    if (finished) return;
    const reveal = () => setReady(true);
    if (document.readyState === "complete") reveal();
    else window.addEventListener("load", reveal, { once: true });
    return () => window.removeEventListener("load", reveal);
  }, [finished]);
  if (finished) return null;
  return (
    <button
      type="button"
      aria-label="跳过开场动画"
      className={styles.prelude}
      data-ready={ready || undefined}
      onClick={() => setFinished(true)}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) setFinished(true);
      }}
    >
      <span className={styles.seal}>
        <svg viewBox="0 0 140 140" fill="none" stroke="currentColor" aria-hidden="true">
          <circle cx="70" cy="70" r="65" strokeDasharray="1 6.56" strokeWidth="3" opacity=".5" />
          <circle cx="70" cy="70" r="56" pathLength="1" strokeDasharray="1" />
        </svg>
        <SigilMark className="absolute w-1/2" />
      </span>
      <span>The Twilight Zone</span>
    </button>
  );
}

export function TwilightShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [intro, setIntro] = useState(path === "/");
  useEffect(() => {
    if (path !== "/") setIntro(false);
  }, [path]);
  return (
    <div className={styles.shell} data-intro={intro || undefined}>
      {path !== "/" && (
        <>
          <Landscape />
          <Link href="/" aria-label="TTZ 返回首页" className={styles.returnHome}>
            <SigilMark className={styles.mark} />
            <span>返回首页</span>
          </Link>
        </>
      )}
      {children}
      {intro && <Prelude />}
    </div>
  );
}
