import type { PublicHighlight, RaidProgressPlan } from "@ttz/contracts";
import { formatTtzDateTime } from "@ttz/time";
import { ArrowLeft, ArrowRight, Maximize2, Minimize2, Play } from "lucide-react";
import { type MotionValue, motion, useSpring, useTransform } from "motion/react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import styles from "./chronicles.module.css";
import { useReducedSceneMotion } from "./use-scene-motion";

interface GalleryProps {
  raid: RaidProgressPlan | null;
  active: boolean;
  position: MotionValue<number>;
  slide: number;
  jump: (step: number, immediate?: boolean) => void;
  photos: PublicHighlight[];
}

export function Chronicles({ raid, active, position, slide, jump, photos }: GalleryProps) {
  const last = photos.length - 1;
  const end = 4 + last;
  const current = photos[slide];
  const reduced = useReducedSceneMotion();
  const [expanded, setExpanded] = useState(false);
  const origin = useRef(0);
  const drag = useRef(false);
  const [spot, setSpot] = useState(false);
  const tilt = useSpring(0, { stiffness: 120, damping: 20 });
  const rise = useSpring(0, { stiffness: 120, damping: 20 });
  const opacity = useTransform(position, [3.45, 3.75, end + 0.25, end + 0.54], [0, 1, 1, 0]);
  const index = useTransform(() => Math.max(-0.44, Math.min(last + 0.44, position.get() - 4)));
  const opening = useTransform(position, [3.43, 3.96, end + 0.09, end + 0.58], [0.52, 1, 1, 1.44]);
  useEffect(() => {
    if (!active || !expanded) return;
    function exit(e: KeyboardEvent) {
      if (e.key === "Escape") setExpanded(false);
    }
    window.addEventListener("keydown", exit);
    return () => window.removeEventListener("keydown", exit);
  }, [active, expanded]);
  useEffect(() => {
    if (!active) {
      setExpanded(false);
    }
  }, [active]);
  return (
    <motion.section
      className={styles.gallery}
      style={{ opacity }}
      aria-label="首杀高光"
      inert={!active}
      data-expanded={expanded || undefined}
    >
      <div className={styles.heading}>
        <p>First Kills</p>
        <h2>首杀高光</h2>
      </div>
      <motion.div className={styles.stack} style={{ scale: reduced ? 1 : opening }}>
        <motion.div
          className={styles.deck}
          animate={{ scale: expanded ? 1.38 : 1 }}
          transition={{ type: "spring", stiffness: 132, damping: 23 }}
          onPointerLeave={() => {
            tilt.set(0);
            rise.set(0);
            setSpot(false);
          }}
          onPointerMove={(event) => {
            if (event.pointerType !== "mouse" || reduced) return;
            const b = event.currentTarget.getBoundingClientRect();
            tilt.set((event.clientX - b.left) / b.width - 0.5);
            rise.set((event.clientY - b.top) / b.height - 0.5);
            if (!spot) setSpot(true);
          }}
          onPanStart={(_, info) => {
            drag.current = Math.abs(info.offset.x) > Math.abs(info.offset.y);
            origin.current = slide;
          }}
          onPan={(_, info) => {
            if (!drag.current) return;
            const distance = Math.max(-1, Math.min(1, -info.offset.x / (window.innerWidth * 0.64)));
            jump(4 + Math.max(0, Math.min(last, origin.current + distance)), true);
          }}
          onPanEnd={(_, info) => {
            if (!drag.current) return;
            const delta = info.offset.x + info.velocity.x * 0.08;
            const next = Math.min(last, Math.max(0, origin.current + (Math.abs(delta) > 40 ? Math.sign(-delta) : 0)));
            jump(4 + next);
          }}
        >
          {photos.map((photo, i) => {
            const encounter =
              raid?.id === photo.progressPlanId ? raid.bosses.find((b) => b.id === photo.bossId) : undefined;
            return (
              <Plate
                key={photo.id}
                name={photo.bossName}
                src={photo.imageUrl}
                index={i}
                position={index}
                selected={slide === i}
                reduced={reduced}
                expanded={expanded}
                tilt={tilt}
                rise={rise}
                lit={spot}
                onReset={() => {
                  drag.current = false;
                }}
                onPick={() => {
                  if (!drag.current) {
                    if (i === slide) setExpanded(!expanded);
                    else jump(i + 4);
                  }
                }}
              >
                <span className={styles.plateNo}>
                  {String(i + 1).padStart(2, "0")}　/　{photo.raidName}
                </span>
                <strong>{photo.bossName}</strong>
                <span>
                  {encounter?.firstKillAt
                    ? `${formatTtzDateTime(encounter.firstKillAt, "yyyy.MM.dd")}　·　${encounter.attemptCount} 次尝试`
                    : photo.season}
                </span>
              </Plate>
            );
          })}
        </motion.div>
      </motion.div>
      <div className={styles.actions}>
        {photos.length > 1 && (
          <>
            <button type="button" aria-label="上一幅" disabled={slide === 0} onClick={() => jump(3 + slide)}>
              <ArrowLeft strokeWidth={1.2} />
            </button>
            {photos.map((photo, i) => (
              <button
                type="button"
                key={photo.id}
                aria-label={photo.bossName}
                aria-pressed={i === slide}
                onClick={() => jump(i + 4)}
              >
                {String(i + 1).padStart(2, "0")}
              </button>
            ))}
            <button type="button" aria-label="下一幅高光" disabled={slide === last} onClick={() => jump(5 + slide)}>
              <ArrowRight strokeWidth={1.2} />
            </button>
          </>
        )}
      </div>
      {current.videoUrl && (
        <a className={styles.video} href={current.videoUrl} target="_blank" rel="noopener noreferrer">
          <Play size={15} /> 观看首杀视频
        </a>
      )}
    </motion.section>
  );
}

interface PlateProps {
  name: string;
  src: string;
  index: number;
  position: MotionValue<number>;
  selected: boolean;
  reduced: boolean;
  expanded: boolean;
  tilt: MotionValue<number>;
  rise: MotionValue<number>;
  lit: boolean;
  onReset: () => void;
  onPick: () => void;
  children: React.ReactNode;
}
function Plate({
  name,
  src,
  index,
  position,
  selected,
  reduced,
  expanded,
  tilt,
  rise,
  lit,
  onReset,
  onPick,
  children,
}: PlateProps) {
  const distance = useTransform(() => index - position.get());
  const x = useTransform(() => `${distance.get() * 103}%`);
  const scale = useTransform(distance, [-1, 0, 1], [0.78, 1, 0.78]);
  const opacity = useTransform(distance, [-1.45, -1, -0.35, 0, 0.35, 1, 1.45], [0, 0.36, 0.8, 1, 0.8, 0.36, 0]);
  const rotateY = useTransform(() => -distance.get() * 26 + (selected ? tilt.get() * 8 : 0));
  const rotateX = useTransform(() => (selected ? -rise.get() * 8 : 0));
  const light = useTransform(
    () =>
      `radial-gradient(ellipse 42% 70% at ${(tilt.get() + 0.5) * 100}% ${(rise.get() + 0.5) * 100}%,color-mix(in srgb, var(--ice) 24%, transparent), transparent)`,
  );
  const pan = useTransform(() => `${Math.max(-1, Math.min(1, distance.get())) * -6}%`);
  const action = expanded ? "还原" : "放大";
  return (
    <motion.button
      type="button"
      className={styles.plate}
      aria-label={selected ? `${action}${name}` : `查看${name}`}
      tabIndex={selected ? 0 : -1}
      onPointerDown={onReset}
      onKeyDown={onReset}
      onClick={onPick}
      style={{
        x,
        scale: reduced ? 1 : scale,
        rotateY: reduced ? 0 : rotateY,
        rotateX: reduced ? 0 : rotateX,
        opacity,
        zIndex: selected ? 2 : 1,
      }}
    >
      <motion.span className={styles.image} style={{ x: reduced ? 0 : pan }}>
        <Image fill unoptimized draggable={false} src={src} alt={name} />
      </motion.span>
      <motion.span className={styles.spot} style={{ background: light, opacity: lit && selected ? 1 : 0 }} />
      <span className={styles.caption}>{children}</span>
      {selected && <span className={styles.zoom}>{expanded ? <Minimize2 size={19} /> : <Maximize2 size={19} />}</span>}
    </motion.button>
  );
}
