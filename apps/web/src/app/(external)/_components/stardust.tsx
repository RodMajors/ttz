import type { MotionValue } from "motion/react";
import { useEffect, useRef } from "react";

function sparkTexture() {
  const spark = document.createElement("canvas");
  spark.width = spark.height = 48;
  const ctx = spark.getContext("2d");
  if (!ctx) return spark;
  const glow = ctx.createRadialGradient(24, 24, 0, 24, 24, 24);
  glow.addColorStop(0, "white");
  glow.addColorStop(0.13, "aliceblue");
  glow.addColorStop(0.23, "lightblue");
  glow.addColorStop(0.32, "rgb(135 206 250 / 28%)");
  glow.addColorStop(1, "transparent");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 48, 48);
  return spark;
}

function attachField(canvas: HTMLCanvasElement, progress: MotionValue<number>, focus: MotionValue<number>) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const sprite = sparkTexture();
  let width = 0,
    height = 0,
    frame = 0,
    time = 0,
    previous = 0;
  let mouseX = -1000,
    mouseY = -1000,
    wave = 0,
    originX = 0,
    originY = 0;
  let driftX = 0,
    driftY = 0;
  let particles: { x: number; y: number; z: number; phase: number; size: number }[] = [];
  const controller = new AbortController();
  const { signal } = controller;
  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const ratio = Math.min(1.5, devicePixelRatio);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    particles = Array.from({ length: Math.min(2150, Math.round(425 + (width * height) / 950)) }, () => ({
      x: Math.random() - 0.5,
      y: Math.random() - 0.5,
      z: Math.random(),
      phase: Math.random() * Math.PI * 2,
      size: 1 + Math.random() ** 5 * 3.6,
    }));
  }
  function paint(now: number) {
    if (!ctx) return;
    frame = requestAnimationFrame(paint);
    const dt = now - previous;
    if (dt < 1000 / 62) return;
    previous = now;
    time += Math.min(dt, 50) * 0.001;
    const p = progress.get();
    const follow = 1 - Math.exp(-Math.min(dt, 50) * 0.005);
    driftX += ((mouseX < 0 ? 0 : mouseX / width - 0.5) * -118 - driftX) * follow;
    driftY += ((mouseX < 0 ? 0 : mouseY / height - 0.5) * -82 - driftY) * follow;
    const orbit = focus.get();
    const crossing = Math.sin(p * Math.PI) ** 4;
    wave = Math.max(0, wave - dt * 0.0012);
    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < particles.length; i++) {
      const star = particles[i];
      const z = (star.z + time * 0.017 + p * 0.84) % 1;
      const depth = 0.53 / (1.26 - z);
      const phase = star.phase + time * 0.42;
      let x = width * (0.5 + star.x * depth * 1.65) + Math.cos(phase) * 14 + driftX * depth;
      let y = height * (0.5 + star.y * depth * 1.65) + Math.sin(phase) * 18 + driftY * depth;
      if (orbit > 0.001 && i % 3 === 0) {
        const angle = star.phase + time * (0.18 + 0.24 * star.z);
        const radius = Math.min(width, height) * (0.23 + star.z * 0.24 + Math.sin(phase * 3) * 0.03);
        x += (width * 0.5 + Math.cos(angle) * radius - x) * orbit;
        y += (height * 0.34 + (Math.sin(angle) * 0.47 - Math.cos(angle) * 0.28) * radius - y) * orbit;
      }
      if (x < -35 || y < -35 || x > width + 35 || y > height + 35) continue;
      const dx = x - mouseX,
        dy = y - mouseY;
      const force = Math.max(0, 1 - (dx * dx + dy * dy) / 37800) ** 2 * 1.28;
      x += dx * force * depth;
      y += dy * force * depth;
      if (wave > 0) {
        const rx = x - originX,
          ry = y - originY;
        const impulse = wave * Math.max(0, 1 - Math.abs(Math.sqrt(rx * rx + ry * ry) - (1 - wave) * 490) / 88);
        x += rx * impulse * 0.28;
        y += ry * impulse * 0.28;
      }
      const r = (star.size + force * 3) * depth * 1.76;
      ctx.globalAlpha = Math.min(1, z * 5, (1 - z) * 7) * (0.64 + 0.31 * Math.sin(phase * 3));
      ctx.drawImage(sprite, x - r, y - r, 2 * r, 2 * r);
      if (crossing > 0.08) {
        ctx.strokeStyle = "lightsteelblue";
        ctx.globalAlpha *= crossing * 0.82;
        ctx.lineWidth = Math.min(1, r * 0.26);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (x - width * 0.5) * crossing * 0.14 * depth, y + (y - height * 0.5) * crossing * 0.14 * depth);
        ctx.stroke();
      }
    }
  }
  function resume() {
    cancelAnimationFrame(frame);
    if (!document.hidden) frame = requestAnimationFrame(paint);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  window.addEventListener(
    "pointermove",
    (event) => {
      mouseX = event.clientX;
      mouseY = event.clientY;
    },
    { signal },
  );
  window.addEventListener(
    "pointerdown",
    (event) => {
      originX = event.clientX;
      originY = event.clientY;
      wave = 1;
    },
    { signal },
  );
  window.addEventListener(
    "pointerout",
    (event) => {
      if (!event.relatedTarget) mouseX = -1000;
    },
    { signal },
  );
  document.addEventListener("visibilitychange", resume, { signal });
  resume();
  return () => {
    observer.disconnect();
    controller.abort();
    cancelAnimationFrame(frame);
  };
}

export function Stardust({ progress, focus }: { progress: MotionValue<number>; focus: MotionValue<number> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) return attachField(ref.current, progress, focus);
  }, [progress, focus]);
  return <canvas className="absolute inset-0 size-full" ref={ref} />;
}
