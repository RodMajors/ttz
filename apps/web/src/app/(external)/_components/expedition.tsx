"use client";

import { useQuery } from "@tanstack/react-query";
import { publicRaidHighlightsSchema } from "@ttz/contracts";
import { ArrowRight, ArrowUp, ArrowUpRight, MoveHorizontal } from "lucide-react";
import {
  AnimatePresence,
  type MotionValue,
  motion,
  useMotionValueEvent,
  useScroll,
  useSpring,
  useTransform,
} from "motion/react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/lib/api-client";
import { Ambience } from "./ambience";
import styles from "./expedition.module.css";
import { Landscape } from "./landscape";
import { SigilMark } from "./sigil-mark";
import common from "./twilight.module.css";
import { useReducedSceneMotion } from "./use-scene-motion";

const Sigil = dynamic(() => import("./sigil").then((module) => module.Sigil), { ssr: false });
const Campaign = dynamic(() => import("./campaign").then((m) => m.Campaign), { ssr: false });
const galleryStart = 4;
const spring = { stiffness: 138, damping: 24, restDelta: 0.0001 };

export function Expedition() {
  const track = useRef<HTMLElement>(null);
  const gallery = useQuery({
    queryKey: ["raid-highlights", "public"],
    queryFn: ({ signal }) => apiRequest("/raid-progress/highlights", publicRaidHighlightsSchema, { signal }),
    retry: false,
    staleTime: 60_000,
  });
  const photos = gallery.data ?? [];
  const count = photos.length;
  const chapters = count ? ["序章", "公会", "战绩", "阵容", "首杀", "招募"] : ["序章", "公会", "战绩", "阵容", "招募"];
  const lastStep = galleryStart + count;
  const { scrollYProgress } = useScroll({ target: track, offset: ["start start", "end end"] });
  const smoothed = useSpring(scrollYProgress, spring);
  const reduced = useReducedSceneMotion();
  const progress = reduced ? scrollYProgress : smoothed;
  const [step, setStep] = useState(0);
  const stepIndex = Math.min(lastStep, step);
  const chapter = stepIndex === lastStep ? chapters.length - 1 : Math.min(stepIndex, galleryStart);
  const finaleActive = stepIndex === lastStep;
  const [observing, setObserving] = useState(false);
  const [showModel, setShowModel] = useState(false);
  const [showCampaign, setShowCampaign] = useState(false);
  const lastStop = useRef(0);
  const position = useTransform(progress, [0, 1], [0, lastStep]);
  const sky = useTransform(
    position,
    count ? [0, 1, 2, 3, lastStep - 1, lastStep] : [0, 1, 2, 3, lastStep],
    count ? [0, 0.5, 0.53, 0.565, 0.65, 1] : [0, 0.5, 0.53, 0.565, 1],
  );
  const opening = useTransform(position, [0, 1, 2], [0, 0.5, 1]);
  const finale = useTransform(position, [lastStep - 1, lastStep], [0.5, 1]);
  useMotionValueEvent(position, "change", (value) => {
    const next = Math.round(value);
    if (next !== step) setStep(next);
    if (!showModel && value > 0.07) setShowModel(true);
    if (!showCampaign && value > 0.85) setShowCampaign(true);
  });
  const jump = useCallback(
    (index: number, immediate = false) => {
      if (!track.current) return;
      const distance = track.current.offsetHeight - window.innerHeight;
      window.scrollTo({
        top: (Math.max(0, distance) * index) / lastStep,
        behavior: reduced || immediate ? "instant" : "smooth",
      });
    },
    [reduced, lastStep],
  );
  useEffect(() => {
    let timer: number;
    let pressed = false;
    function pointerDown() {
      pressed = true;
      window.clearTimeout(timer);
    }
    function pointerUp() {
      pressed = false;
      window.clearTimeout(timer);
      timer = window.setTimeout(settle, 210);
    }
    function settle() {
      const offset = scrollYProgress.get() * lastStep;
      const within = offset % 1;
      if (pressed) return;
      const threshold = offset > lastStop.current ? 0.25 : 0.75;
      lastStop.current = offset;
      const gallery = offset > galleryStart && offset < lastStep - 1;
      if (gallery && Math.abs(offset - Math.round(offset)) > 0.035) {
        jump(threshold < 0.5 ? Math.ceil(offset) : Math.floor(offset));
      } else if (within > 0.24 && within < 0.76) {
        jump(Math.floor(offset) + (within >= threshold ? 1 : 0));
      }
    }
    function onScroll() {
      setObserving(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(settle, 210);
    }
    window.addEventListener("scroll", onScroll);
    window.addEventListener("pointerdown", pointerDown);
    window.addEventListener("pointerup", pointerUp);
    window.addEventListener("pointercancel", pointerUp);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointerdown", pointerDown);
      window.removeEventListener("pointerup", pointerUp);
      window.removeEventListener("pointercancel", pointerUp);
    };
  }, [jump, scrollYProgress, lastStep]);
  useEffect(() => {
    function navigate(event: KeyboardEvent) {
      if (event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented) return;
      if (event.key === "Escape") setObserving(false);
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        jump(Math.min(lastStep, Math.max(0, step + (event.key === "ArrowRight" ? 1 : -1))));
      }
    }
    window.addEventListener("keydown", navigate);
    return () => window.removeEventListener("keydown", navigate);
  }, [step, jump, lastStep]);
  return (
    <main className={styles.track} ref={track} style={{ height: `${(lastStep + 1) * 100}dvh` }}>
      <div className={styles.stage} data-observing={observing || undefined}>
        <Landscape
          progress={sky}
          travel={position}
          observing={observing}
          onObserve={chapter === 0 ? () => setObserving(!observing) : undefined}
        />
        <header className={styles.bar} inert={observing}>
          <button type="button" onClick={() => jump(0)} aria-label="TTZ 回到序章">
            <SigilMark className={common.mark} />
          </button>
          <nav aria-label="公会站章节">
            {chapters.map((name, index) => (
              <button
                type="button"
                key={name}
                aria-current={chapter === index ? "step" : undefined}
                onClick={() => jump(index === chapters.length - 1 ? lastStep : index)}
              >
                {name}
                {index === chapter && (
                  <motion.i layoutId="current-chapter" transition={{ type: "spring", stiffness: 310, damping: 31 }} />
                )}
              </button>
            ))}
          </nav>
          <Link className={styles.login} href="/login" prefetch={false}>
            成员登录 <ArrowUpRight strokeWidth={1.4} size={18} />
          </Link>
        </header>
        <Prologue progress={opening} active={chapter === 0 && !observing} />
        <Guild progress={opening} active={chapter === 1} showModel={showModel} />
        {showCampaign && (
          <Campaign
            chapter={finaleActive ? -1 : chapter}
            photos={photos}
            position={position}
            jump={jump}
            slide={Math.max(0, Math.min(count - 1, step - galleryStart))}
          />
        )}
        <Invitation progress={finale} active={finaleActive} />
        <footer className={styles.foot} inert={observing}>
          <Ambience />
          <button type="button" className={styles.advance} onClick={() => jump((stepIndex + 1) % (lastStep + 1))}>
            {finaleActive ? (
              <>
                <ArrowUp size={24} strokeWidth={1} />
                回到序章
              </>
            ) : (
              <>
                {chapter === 0 ? "向下探索" : chapter === 4 && step < lastStep - 1 ? "下一幅" : "继续探索"}
                <svg aria-hidden="true" viewBox="0 0 32 30" width="32" height="30" fill="none" stroke="currentColor">
                  <path d="m3 8 13 9 13-9M9 18l7 5 7-5" />
                  <path d="m16 0 2 5-2 5-2-5Z" fill="currentColor" stroke="none" />
                </svg>
              </>
            )}
          </button>
          <div className={styles.counter} aria-hidden="true">
            <AnimatePresence initial={false} mode="popLayout">
              <motion.b
                key={chapter}
                initial={{ y: 10, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: -10, opacity: 0 }}
                transition={{ duration: 0.24 }}
              >
                0{chapter + 1}
              </motion.b>
            </AnimatePresence>
            <span>
              <motion.i style={{ scaleX: progress }} />
            </span>
            0{chapters.length}
          </div>
        </footer>
      </div>
    </main>
  );
}

type ChapterProps = { progress: MotionValue<number>; active: boolean };

const titleModes = ["mist", "tilt", "drift", "zoom", "focus"] as const;

function Prologue({ progress, active }: ChapterProps) {
  const opacity = useTransform(progress, [0, 0.12, 0.28], [1, 1, 0]);
  const scale = useTransform(progress, [0, 0.12, 0.31], [1, 1.05, 1.45]);
  const reduced = useReducedSceneMotion();
  const [cycle, setCycle] = useState(0);
  const mode = titleModes[cycle % titleModes.length];
  return (
    <motion.section className={styles.prologue} style={{ opacity, scale: reduced ? 1 : scale }} inert={!active}>
      <h1 lang="en" aria-label="The Twilight Zone">
        <button
          type="button"
          className={styles.logotype}
          aria-label="The Twilight Zone · 切换字体与动效"
          title="点击切换字体与动效"
          data-mode={mode}
          onClick={() => setCycle((n) => n + 1)}
        >
          {["THE", "TWILIGHT", "ZONE"].map((word, i) => (
            <span aria-hidden="true" key={cycle + word} className={styles.word}>
              {Array.from(word).map((letter, j) => {
                const n = [0, 3, 11][i] + j;
                const delay =
                  (mode === "zoom"
                    ? Math.abs(7 - n)
                    : mode === "drift"
                      ? 14 - n
                      : mode === "focus"
                        ? (n * 7) % 15
                        : n) * 0.036;
                return (
                  <span
                    key={j}
                    style={{ animationDelay: cycle === 0 ? `calc(var(--intro-delay, 0s) + ${delay}s)` : `${delay}s` }}
                  >
                    {letter}
                  </span>
                );
              })}
            </span>
          ))}
        </button>
      </h1>
      <p className={styles.realm}>
        魔兽世界 <i /> 伊森利恩 <i /> 部落
      </p>
    </motion.section>
  );
}

const stories = [
  {
    title: "公会",
    headline: "暮色中集结",
    text: (
      <>
        我们是 The Twilight Zone，朋友们叫我们 TTZ。
        <br />
        在伊森利恩，我们为部落而战。
      </>
    ),
  },
  {
    title: "团队副本",
    headline: "再来一次",
    text: (
      <>
        倒数结束，坦克接怪，治疗抬血。
        <br />
        团灭后那句「再来一次」，是我们最熟悉的默契。
      </>
    ),
  },
  {
    title: "大秘境",
    headline: "五个人的路",
    text: (
      <>
        一把钥匙，五个位置。
        <br />
        从第一波拉怪到最后一次打断，谁都少不了。
      </>
    ),
  },
];

function Guild({ progress, active, showModel }: ChapterProps & { showModel: boolean }) {
  const [story, setStory] = useState(0);
  const reduced = useReducedSceneMotion();
  const opacity = useTransform(progress, [0.22, 0.37, 0.63, 0.78], [0, 1, 1, 0]);
  const offset = useTransform(progress, [0.24, 0.43, 0.6, 0.78], ["-26%", "0%", "0%", "18%"]);
  const rotate = useTransform(progress, [0.2, 0.48, 0.58, 0.82], [-75, 0, 0, 60]);
  const scale = useTransform(progress, [0.2, 0.47, 0.56, 0.81], [0.4, 1, 1, 1.8]);
  return (
    <motion.section className={styles.guild} style={{ opacity }} inert={!active}>
      <motion.div className={styles.narrative} style={reduced ? {} : { x: offset }}>
        <p className={styles.kicker}>The Guild</p>
        <div aria-live="polite" className={styles.story}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={story}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -9 }}
              transition={{ duration: 0.22 }}
            >
              <h2>{stories[story].headline}</h2>
              <p>{stories[story].text}</p>
            </motion.div>
          </AnimatePresence>
        </div>
        <div className={styles.topics}>
          {stories.map((item, index) => (
            <button type="button" key={item.title} aria-pressed={index === story} onClick={() => setStory(index)}>
              {item.title}
            </button>
          ))}
        </div>
      </motion.div>
      <motion.div style={reduced ? {} : { rotate, scale }} className={styles.sigil}>
        {showModel && <Sigil active={active} />}
        {!reduced && (
          <span>
            <MoveHorizontal size={16} strokeWidth={1.5} /> 拖动旋转
          </span>
        )}
      </motion.div>
    </motion.section>
  );
}

function Invitation({ progress, active }: ChapterProps) {
  const opacity = useTransform(progress, [0.72, 0.88], [0, 1]);
  const y = useTransform(progress, [0.73, 0.95], ["35%", "0%"]);
  const reduced = useReducedSceneMotion();
  return (
    <motion.section className={styles.invitation} style={{ opacity, y: reduced ? 0 : y }} inert={!active}>
      <p className={styles.kicker}>Join the Guild</p>
      <h2>下一场，并肩作战</h2>
      <p className={styles.joinHint}>微信扫码联系 HR，并在游戏内提交申请</p>
      <Link href="/recruitment" prefetch={active ? null : false}>
        加入我们 <ArrowRight size={24} strokeWidth={1.25} />
      </Link>
    </motion.section>
  );
}
