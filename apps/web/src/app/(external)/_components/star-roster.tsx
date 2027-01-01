"use client";

import { useQuery } from "@tanstack/react-query";
import { type PublicRosterMember, publicGuildRosterSchema } from "@ttz/contracts";
import { MoveHorizontal, Orbit, Shield, Sparkle, Swords } from "lucide-react";
import { type MotionValue, motion, useTransform } from "motion/react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { apiRequest } from "@/lib/api-client";
import styles from "./star-roster.module.css";
import { useReducedSceneMotion } from "./use-scene-motion";

const roles = ["全部", "坦克", "治疗", "输出", "未定"] as const;
const roleIcons = [Orbit, Shield, Sparkle, Swords, Orbit];
function heroOf({ name, className, activeSpecName, classColor, role }: PublicRosterMember) {
  const category = role === "TANK" ? 1 : role === "HEALER" ? 2 : role === "DPS" ? 3 : 4;
  const color = classColor && /^#[a-f0-9]{6}$/i.test(classColor) ? classColor : "var(--ice)";
  return [name, activeSpecName ? activeSpecName + className : `${className} · 专精未知`, category, color] as const;
}
type Hero = ReturnType<typeof heroOf>;

export function StarRoster({ position, active }: { position: MotionValue<number>; active: boolean }) {
  const reduced = useReducedSceneMotion();
  const [filter, setFilter] = useState(0);
  const [selected, setSelected] = useState(0);
  const roster = useQuery({
    queryKey: ["public", "roster"],
    queryFn: ({ signal }) => apiRequest("/public/roster", publicGuildRosterSchema, { signal }),
    enabled: active,
    retry: false,
  });
  const heroes = useMemo(() => roster.data?.map(heroOf) ?? [], [roster.data]);
  const choice =
    heroes[selected] && (!filter || heroes[selected][2] === filter)
      ? selected
      : Math.max(
          0,
          heroes.findIndex((h) => h[2] === filter),
        );
  const [name, spec, role, color] = heroes[choice] ?? ["", "", 0, "var(--ice)"];
  const Icon = roleIcons[role];
  const opacity = useTransform(position, [2.48, 2.82, 3.18, 3.52], [0, 1, 1, 0]);
  const scale = useTransform(position, [2.43, 2.97, 3.12, 3.6], [0.55, 1, 1, 1.7]);
  const y = useTransform(position, [2.4, 2.92, 3.1, 3.6], [82, 0, 0, -72]);
  return (
    <motion.section className={styles.roster} inert={!active} style={{ opacity }} aria-label="核心阵容">
      <motion.div className={styles.copy} style={{ y: reduced ? 0 : y }}>
        <p className={styles.kicker}>The Roster</p>
        <h2>核心阵容</h2>
        <div className={styles.filters}>
          {roles.map((label, i) => (
            <button
              type="button"
              key={label}
              aria-label={label}
              disabled={i !== 0 && !heroes.some((h) => h[2] === i)}
              aria-pressed={filter === i}
              onClick={() => {
                setFilter(i);
                if (i && i !== role) setSelected(heroes.findIndex((hero) => hero[2] === i));
              }}
            >
              {label}
              <sup aria-hidden="true">{i === 0 ? heroes.length : heroes.filter((hero) => hero[2] === i).length}</sup>
            </button>
          ))}
        </div>
        <div aria-live="polite" className={styles.selected}>
          {name ? (
            <span key={name}>
              <Icon aria-hidden="true" size={19} strokeWidth={1.4} />
              <strong style={{ color: `color-mix(in srgb, ${color} 72%,white)` }}>{name}</strong>
              {spec} · {roles[role]}
            </span>
          ) : (
            <span>
              {roster.isPending ? (
                "正在读取阵容…"
              ) : roster.isError ? (
                <button type="button" onClick={() => void roster.refetch()}>
                  暂时无法读取阵容 · 重试
                </button>
              ) : (
                "暂无主力角色"
              )}
            </span>
          )}
        </div>
      </motion.div>
      <motion.div className={styles.cloud} style={{ scale: reduced ? 1 : scale }}>
        <Constellation
          heroes={heroes}
          active={active}
          reduced={reduced}
          filter={filter}
          selected={choice}
          select={setSelected}
        />
        <p className={styles.hint} hidden={!name}>
          <MoveHorizontal size={16} aria-hidden="true" />
          拖动星图 · 点选成员
        </p>
      </motion.div>
    </motion.section>
  );
}

interface SkyProps {
  heroes: Hero[];
  active: boolean;
  reduced: boolean;
  selected: number;
  filter: number;
  select: (index: number) => void;
}

function constellation(heroes: Hero[]) {
  const stars = heroes.map((_, i) => {
    const height = ((i + 0.5) * 2) / heroes.length - 1;
    const radius = Math.sqrt(1 - height * height);
    const angle = i * 2.399963;
    if (heroes.length === 1) return { x: 0, y: 0, z: 0 };
    return { x: Math.cos(angle) * radius, y: height, z: Math.sin(angle) * radius };
  });

  const links = stars.flatMap((star, i) =>
    stars.flatMap((other, j) =>
      j > i && Math.hypot(star.x - other.x, star.y - other.y, star.z - other.z) < 0.91 ? [[i, j]] : [],
    ),
  );

  return { stars, links };
}
function Constellation({ heroes, active, reduced, selected, filter, select }: SkyProps) {
  const { stars, links } = useMemo(() => constellation(heroes), [heroes]);
  const map = useRef<HTMLDivElement>(null);
  const view = useRef({ yaw: 0.3, pitch: -0.52 });
  useEffect(() => {
    const container = map.current;
    if (!container || !active) return;
    const sky = container.querySelector("canvas");
    if (!sky) return;
    const ctx = sky.getContext("2d");
    const labels = Array.from(container.querySelectorAll("button"));
    const points = stars.map(() => ({ x: 0, y: 0, z: 0, px: 0, py: 0 }));
    const colors = heroes.map((h) => h[3]);
    const { current: camera } = view;
    let drag: { x: number; y: number; id: number; yaw: number; pitch: number } | undefined;
    let moved = false;
    let frame = 0;
    let last = 0;
    let hover = container.matches(":hover");
    let focused = container.matches(":has(:focus-visible)");
    let spotlight = -1;
    let speed = 0;
    let w = 0;
    let h = 0;
    const ice = getComputedStyle(container).getPropertyValue("--ice");
    function render(time: number) {
      const dt = Math.max(0, Math.min(50, time - last)) / 1000;
      const blend = reduced || !last ? 1 : 1 - Math.exp(-dt * (drag ? 36 : 15));
      last = time;
      if (!drag && !reduced) {
        speed += (hover || focused ? -speed : 0.115 - speed) * (1 - Math.exp(-dt * 4));
        camera.yaw += dt * speed;
      }
      const cos = Math.cos(camera.yaw);
      const sin = Math.sin(camera.yaw);
      const c = Math.cos(camera.pitch);
      const s = Math.sin(camera.pitch);
      for (let i = 0; i < stars.length; i++) {
        const star = stars[i];
        const z = star.z * cos - star.x * sin;
        const p = points[i];
        p.z = z * c + star.y * s;
        const depth = 1 + p.z * 0.14;
        p.x = w * (0.5 + (star.x * cos + star.z * sin) * 0.424 * depth);
        p.y = h * (0.5 + (star.y * c - z * s) * 0.41 * depth);
      }
      const dx = Math.min(98, w * 0.195);
      const dy = Math.min(40, h * 0.118);
      for (let pass = 0; pass < 5; pass++) {
        for (let i = 0; i < points.length; i++) {
          const a = points[i];
          for (let j = i + 1; j < points.length; j++) {
            const b = points[j];
            const x = a.x - b.x;
            const y = a.y - b.y;
            if (Math.abs(x) >= dx || Math.abs(y) >= dy) continue;
            if (Math.abs(x) / dx > Math.abs(y) / dy) {
              const shift = Math.sign(x || 1) * (dx - Math.abs(x)) * 0.5;
              a.x += shift;
              b.x -= shift;
            } else {
              const shift = Math.sign(y || 1) * (dy - Math.abs(y)) * 0.5;
              a.y += shift;
              b.y -= shift;
            }
          }
        }
      }
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        const label = labels[i];
        p.x = Math.max(dx * 0.48, Math.min(w - dx * 0.48, p.x));
        p.px += (p.x - p.px) * blend;
        p.py += (p.y - p.py) * blend;
        const zoom = selected === i ? 1.17 : 0.88 + 0.16 * p.z;
        label.style.transform = `translate(${p.px}px,${p.py}px) translate(-50%, -50%) scale(${zoom})`;
        label.style.opacity = String(label.disabled ? 0.13 : selected === i ? 1 : 0.74 + 0.23 * p.z);
        label.style.zIndex = String(selected === i ? 30 : Math.round((p.z + 1) * 10));
      }
      if (ctx) {
        ctx.clearRect(0, 0, w, h);
        ctx.strokeStyle = ice;
        ctx.lineWidth = 0.85;
        for (let k = 0; k < links.length; k++) {
          const edge = links[k];
          const a = points[edge[0]];
          const b = points[edge[1]];
          const hero = spotlight < 0 ? selected : spotlight;
          const lit = edge[0] === hero || edge[1] === hero;
          ctx.strokeStyle = lit && colors[hero].startsWith("#") ? colors[hero] : ice;
          ctx.globalAlpha = lit ? 0.56 : filter || spotlight >= 0 ? 0.055 : 0.18 + (a.z + b.z) * 0.067;
          ctx.beginPath();
          ctx.moveTo(a.px, a.py - 12);
          ctx.lineTo(b.px, b.py - 12);
          ctx.stroke();
        }
      }
      if (!reduced) frame = requestAnimationFrame(render);
    }
    function resize() {
      if (!container || !sky) return;
      const ratio = Math.min(devicePixelRatio, 2);
      w = container.clientWidth;
      h = container.clientHeight;
      last = 0;
      sky.width = Math.ceil(w * ratio);
      sky.height = Math.ceil(h * ratio);
      ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
      cancelAnimationFrame(frame);
      render(performance.now());
    }
    function down(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0) return;
      moved = false;
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId, ...camera };
      speed = 0;
    }
    function move(e: PointerEvent) {
      const button = e.target instanceof HTMLElement ? e.target.closest("button") : null;
      spotlight = !drag && button ? labels.indexOf(button) : -1;
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) container?.setPointerCapture(e.pointerId);
      moved = true;
      speed = Math.min(2, Math.max(-2, e.movementX * 0.055));
      camera.yaw = drag.yaw + (4 * dx) / w;
      camera.pitch = drag.pitch - (3 * dy) / h;
      if (reduced) render(performance.now());
    }
    function end() {
      drag = undefined;
    }
    function enter(e: PointerEvent) {
      hover = e.pointerType === "mouse";
    }
    function focus(e: FocusEvent) {
      focused = e.type === "focusin" && e.target instanceof HTMLElement && e.target.matches(":focus-visible");
    }
    function leave() {
      hover = false;
      spotlight = -1;
      if (!moved) end();
    }
    function click(e: MouseEvent) {
      if (moved && e.detail) e.stopPropagation();
    }
    const watcher = new ResizeObserver(resize);
    watcher.observe(container);
    container.addEventListener("pointerdown", down);
    container.addEventListener("pointermove", move);
    container.addEventListener("pointerup", end);
    container.addEventListener("pointercancel", end);
    container.addEventListener("pointerenter", enter);
    container.addEventListener("pointerleave", leave);
    container.addEventListener("focusin", focus);
    container.addEventListener("focusout", focus);
    container.addEventListener("click", click, true);
    return () => {
      watcher.disconnect();
      cancelAnimationFrame(frame);
      container.removeEventListener("pointerdown", down);
      container.removeEventListener("pointermove", move);
      container.removeEventListener("pointerup", end);
      container.removeEventListener("pointercancel", end);
      container.removeEventListener("pointerenter", enter);
      container.removeEventListener("pointerleave", leave);
      container.removeEventListener("focusin", focus);
      container.removeEventListener("focusout", focus);
      container.removeEventListener("click", click, true);
    };
  }, [active, reduced, filter, selected, heroes, stars, links]);
  return (
    <div className={styles.map} ref={map}>
      <canvas />
      {heroes.map(([name, spec, role, color], index) => (
        <button
          type="button"
          data-role={role}
          disabled={!!filter && filter !== role}
          style={{ "--point": `color-mix(in srgb, ${color} 76%, white)` } as CSSProperties}
          key={name + index}
          aria-pressed={selected === index}
          aria-label={`${name}，${spec}`}
          onClick={() => select(index)}
        >
          <i />
          <span>{name}</span>
        </button>
      ))}
    </div>
  );
}
