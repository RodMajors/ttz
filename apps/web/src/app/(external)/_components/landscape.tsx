"use client";

import { type MotionValue, motion, useMotionValue, useSpring, useTransform } from "motion/react";
import { useEffect } from "react";
import { Eclipse } from "./eclipse";
import styles from "./landscape.module.css";
import { Stardust } from "./stardust";
import { useReducedSceneMotion } from "./use-scene-motion";

const inertia = { stiffness: 58, damping: 20, restDelta: 0.001 };

interface LandscapeProps {
  progress?: MotionValue<number>;
  travel?: MotionValue<number>;
  observing?: boolean;
  onObserve?: () => void;
}

export function Landscape({ progress, travel, observing = false, onObserve }: LandscapeProps) {
  const reduced = useReducedSceneMotion();
  const still = useMotionValue(0);
  const p = progress ?? still;
  const x = useSpring(0, inertia);
  const y = useSpring(0, inertia);
  const focus = useSpring(0, { stiffness: 34, damping: 12 });
  useEffect(() => {
    if (reduced) focus.jump(observing ? 1 : 0);
    else focus.set(observing ? 1 : 0);
  }, [focus, observing, reduced]);
  useEffect(() => {
    if (reduced) {
      x.jump(0);
      y.jump(0);
      return;
    }
    function aim(event: PointerEvent) {
      if (event.pointerType !== "mouse") return;
      x.set(event.clientX / window.innerWidth - 0.5);
      y.set(event.clientY / window.innerHeight - 0.5);
    }
    window.addEventListener("pointermove", aim);
    return () => window.removeEventListener("pointermove", aim);
  }, [reduced, x, y]);
  const skyX = useTransform(() => x.get() * -39);
  const skyY = useTransform(() => y.get() * -18);
  const skyScale = useTransform(p, [0, 0.35, 0.62, 1], [1, 1.62, 1.92, 1.09]);
  const skyRotate = useTransform(p, [0, 0.45, 1], [0, -9, 0]);
  const sunX = useTransform(() => x.get() * -28);
  const sunY = useTransform(() => y.get() * -16);
  const eclipse = useTransform(p, [0, 0.17, 0.39, 0.66, 0.82, 1], [1, 1.64, 5, 4, 2.3, 0.82]);
  const sunScale = useTransform(() => eclipse.get() + focus.get() * 0.82);
  const lights = useTransform(p, [0, 0.12, 0.31, 0.66, 0.88, 1], [0.66, 0.83, 0, 0, 0.35, 0.91]);
  const aurora = useTransform(() => Math.max(lights.get(), focus.get() * 0.94));
  const sunOpacity = useTransform(p, [0, 0.24, 0.38, 0.72, 0.93], [1, 0.78, 0, 0, 1]);
  const ridgeX = useTransform(() => x.get() * -102);
  const ridgeY = useTransform(() => y.get() * -49);
  const ridgeScale = useTransform(p, [0, 0.41, 0.65, 1], [1, 1.78, 2.15, 1.07]);
  const foreground = useTransform(p, [0.74, 0.98], [0, 1]);
  const groundX = useTransform(() => x.get() * -83);
  const groundY = useTransform(() => y.get() * -30);
  const groundScale = useTransform(p, [0, 0.34, 0.73, 1], [1, 2.6, 3, 1.035]);
  const shade = useTransform(p, [0, 0.16, 0.34, 0.66, 0.87, 1], [0, 0.06, 0.78, 0.8, 0.22, 0.11]);
  const landscape = useTransform(p, [0, 0.23, 0.38, 0.75, 0.98], [1, 1, 0, 0, 1]);
  return (
    <div className={styles.scene} data-interior={!progress || undefined} data-observing={observing || undefined}>
      <motion.div
        className={styles.sky}
        style={reduced ? {} : { x: skyX, y: skyY, scale: skyScale, rotate: skyRotate }}
      />
      {progress && <motion.div className={styles.aurora} style={{ opacity: aurora }} />}
      <motion.div
        className={styles.sun}
        style={{ x: sunX, y: sunY, scale: reduced ? 1 : sunScale, opacity: sunOpacity }}
      >
        {!reduced && progress && <Eclipse opacity={sunOpacity} focus={focus} scale={sunScale} x={x} y={y} />}
      </motion.div>
      <motion.div
        className={styles.ridges}
        style={{ x: ridgeX, y: ridgeY, scale: reduced ? 1 : ridgeScale, opacity: landscape }}
      />
      <motion.div
        className={styles.foreground}
        style={{ x: groundX, y: groundY, scale: reduced ? 1 : groundScale, opacity: progress ? foreground : 1 }}
      >
        <div className={styles.crag} />
        <div className={styles.warrior} />
      </motion.div>
      <motion.div className={styles.shade} style={{ opacity: shade }} />
      {!reduced && <Stardust progress={travel ?? still} focus={focus} />}
      {onObserve && (
        <button
          type="button"
          className={styles.observe}
          onClick={onObserve}
          aria-label="观星模式"
          aria-pressed={observing}
        >
          <span>{observing ? "返回序章" : "观星"}</span>
        </button>
      )}
    </div>
  );
}
