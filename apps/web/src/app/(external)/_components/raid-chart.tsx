import { formatTtzDateTime } from "@ttz/time";
import { Check, Crown, Shield, Swords } from "lucide-react";
import { AnimatePresence, type MotionValue, motion, useTransform } from "motion/react";
import { useState } from "react";
import { GameIcon } from "@/components/game-icon";
import type { Encounter, Raid } from "./campaign";
import styles from "./raid-chart.module.css";
import { useReducedSceneMotion } from "./use-scene-motion";

interface ChartProps {
  raid: Raid;
  active: boolean;
  position: MotionValue<number>;
  archived: boolean;
  loading: boolean;
}

const states = { DEFEATED: "已击败", PROGRESSING: "开荒中", NOT_STARTED: "未挑战" };

export function RaidChart({ raid, position, active, archived, loading }: ChartProps) {
  const { bosses } = raid;
  const [selected, select] = useState<string>();
  const kills = bosses.filter((b) => b.status === "DEFEATED");
  const current =
    bosses.find((b) => b.id === selected) ??
    bosses.find((b) => b.status === "PROGRESSING") ??
    kills.at(-1) ??
    bosses[0];
  const breakdown = countPhases(current);
  const reduced = useReducedSceneMotion();
  const opacity = useTransform(position, [1.48, 1.79, 2.22, 2.52], [0, 1, 1, 0]);
  const scale = useTransform(position, [1.45, 2, 2.55], [1.28, 1, 1.16]);
  const x = useTransform(position, [1.47, 1.78, 2.22, 2.5], ["-30%", "0%", "0%", "20%"]);
  const reveal = useTransform(position, [1.46, 1.76], [0, 1]);
  const score = useTransform(reveal, [0, 1], [0, kills.length], {
    mixer: (_, end) => (fraction) => Math.round(fraction * end),
  });
  return (
    <motion.section aria-label="团本战绩" className={styles.chart} inert={!active} style={{ opacity }}>
      <motion.div className={styles.backdrop} style={reduced ? {} : { scale }}>
        {raid.raidBackground && (
          <GameIcon
            key={raid.raidBackground}
            src={raid.raidBackground}
            alt=""
            onError={(e) => {
              e.currentTarget.hidden = true;
            }}
          />
        )}
      </motion.div>
      <div className={styles.content}>
        <motion.div className={styles.score} style={reduced ? {} : { x }}>
          <p className={styles.label}>
            Raid Progress <span>{raid.season}</span>
          </p>
          <h2>{raid.raidName}</h2>
          <div role="img" className={styles.total} aria-label={`史诗难度，已击败 ${kills.length} / ${bosses.length}`}>
            <span>M</span>
            <motion.b>{reduced ? kills.length : score}</motion.b>
            <i /> {bosses.length}
          </div>
          <div className={styles.meta}>
            <div>
              <span>伊森利恩排名 · 示例</span>
              <strong>№ 12</strong>
            </div>
            <div>
              <span>活动时间 · 示例</span>
              <strong>周四 / 周日　20:00 – 23:00</strong>
            </div>
          </div>
        </motion.div>
        <div className={styles.detail} aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={current.id}
              initial={{ opacity: 0, scale: 0.85, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.23 }}
            >
              <EncounterDial boss={current} breakdown={breakdown} />
              <h3>{current.name}</h3>
              <p>
                {states[current.status]}
                <i /> {current.attemptCount} 次尝试
              </p>
              <p>
                {current.firstKillAt
                  ? `首杀　${formatTtzDateTime(current.firstKillAt, "yyyy.MM.dd　HH:mm")}`
                  : current.status === "PROGRESSING"
                    ? [
                        current.bestPhaseNumber &&
                          `P${current.bestPhaseNumber}${current.bestPhaseIsIntermission ? " 转场" : ""}`,
                        current.bestPercent != null && `剩余 ${current.bestPercent.toFixed(2)}%`,
                      ]
                        .filter(Boolean)
                        .join("　·　")
                    : null}
              </p>
              <div className={styles.breakdown}>
                {breakdown.map(({ name, count }, i) => (
                  <span key={name} data-phase={i % 4}>
                    {name} × {count}
                  </span>
                ))}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
        <div className={styles.timeline}>
          <div className={styles.legend}>
            <span>首领轨迹</span>
            <span>
              {loading ? "同步中 · 上次记录" : archived ? "WCL 快照" : "WCL"}　
              {raid.lastSyncedAt ? formatTtzDateTime(raid.lastSyncedAt, "yyyy.MM.dd HH:mm") : "等待同步"}
            </span>
          </div>
          <div className={styles.path}>
            {bosses.map((boss, index) => (
              <motion.button
                key={boss.id}
                type="button"
                data-state={boss.status}
                aria-pressed={current.id === boss.id}
                aria-label={`${boss.name}，${states[boss.status]}`}
                onClick={() => select(boss.id)}
                title={boss.name}
                initial={false}
                animate={{ opacity: active ? 1 : 0, y: active ? 0 : 18 }}
                transition={{ duration: 0.3, delay: active ? index * 0.042 : 0 }}
              >
                <span>
                  {boss.status === "DEFEATED" ? (
                    <Check size={16} strokeWidth={1.6} />
                  ) : boss.status === "PROGRESSING" ? (
                    <Swords size={15} />
                  ) : (
                    String(index + 1).padStart(2, "0")
                  )}
                </span>
                <small>{boss.name}</small>
              </motion.button>
            ))}
          </div>
        </div>
      </div>
    </motion.section>
  );
}

function countPhases(boss: Encounter) {
  const phases = new Map<string, number>();
  for (const { phaseNumber, isIntermission } of boss.pullPhases) {
    const phase = phaseNumber ? `P${phaseNumber}${isIntermission ? " 转场" : ""}` : "未知阶段";
    phases.set(phase, (phases.get(phase) ?? 0) + 1);
  }
  if (phases.size === 1 && phases.has("未知阶段")) return [];
  let start = 0;
  return Array.from(phases, ([name, count]) => {
    const length = (100 * count) / boss.pullPhases.length;
    const segment = { name, count, length, start };
    start += length;
    return segment;
  });
}

function EncounterDial({ boss, breakdown }: { boss: Encounter; breakdown: ReturnType<typeof countPhases> }) {
  const [failed, setFailed] = useState(false);
  const Icon = boss.status === "DEFEATED" ? Crown : boss.status === "PROGRESSING" ? Swords : Shield;
  return (
    <div className={styles.seal} aria-hidden="true">
      <svg aria-hidden="true" viewBox="-60 -60 120 120" stroke="currentColor" strokeWidth=".55" fill="none">
        <circle r="51" strokeDasharray=".6 3.405" strokeWidth="4" />
        <circle r="44" />
        <path d="M0 -59 51 0 0 59 -51 0Z M0 -53 56 0 0 53 -56 0Z" />
      </svg>
      <svg aria-hidden="true" viewBox="-60 -60 120 120" fill="none" className={styles.ring}>
        {breakdown.map(({ name, length, start }, i) => (
          <circle
            key={name}
            r="47"
            strokeWidth="2.4"
            data-phase={i % 4}
            stroke="var(--phase)"
            pathLength="100"
            strokeDasharray={`${Math.max(0.12, length - 0.9)} 100`}
            strokeDashoffset={-start}
          />
        ))}
      </svg>
      {boss.icon && !failed ? (
        <GameIcon src={boss.icon} alt="" onError={() => setFailed(true)} />
      ) : (
        <Icon strokeWidth={1.1} />
      )}
    </div>
  );
}
