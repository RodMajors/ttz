"use client";

import { useEffect, useRef, useState } from "react";
import { PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { SigilMark } from "./sigil-mark";
import { buildSigil } from "./sigil-model";

const turn = Math.PI * 2;

function nearestTurn(angle: number) {
  return Math.round(angle / turn) * turn;
}

function attachSigil(canvas: HTMLCanvasElement, onReady: (ready: boolean) => void) {
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!context) return;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  const camera = new PerspectiveCamera(36, 1, 1, 500);
  camera.position.z = 340;
  const scene = new Scene();
  const model = buildSigil();
  scene.add(model.root);

  let running = false;
  let frame = 0;
  let last = 0;
  let elapsed = 0;
  let yaw = 0;
  let pitch = 0;
  let targetYaw = 0;
  let targetPitch = 0;
  let drag: { id: number; x: number; y: number; yaw: number; pitch: number } | undefined;

  function draw(now: number) {
    const delta = Math.min(0.05, (now - last) / 1000);
    last = now;
    elapsed += delta;
    const blend = 1 - Math.exp(-delta * (drag ? 24 : 5));
    yaw += (targetYaw - yaw) * blend;
    pitch += (targetPitch - pitch) * blend;
    model.pose(elapsed, yaw, pitch);
    renderer.render(scene, camera);
    frame = requestAnimationFrame(draw);
  }

  function update() {
    cancelAnimationFrame(frame);
    if (!running || document.hidden || context?.isContextLost()) return;
    last = performance.now();
    draw(last);
    onReady(true);
  }

  function resize() {
    const side = Math.min(1200, Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2)));
    if (side && (canvas.width !== side || canvas.height !== side)) renderer.setSize(side, side, false);
  }

  function down(event: PointerEvent) {
    if (!running || drag || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw, pitch };
  }

  function move(event: PointerEvent) {
    if (!running || (drag && event.pointerId !== drag.id)) return;
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    if (drag) {
      targetYaw = drag.yaw + ((event.clientX - drag.x) / box.width) * turn;
      targetPitch = drag.pitch + ((event.clientY - drag.y) / box.height) * Math.PI;
    } else if (event.pointerType !== "touch") {
      targetYaw = nearestTurn(yaw) + ((event.clientX - box.left) / box.width - 0.5) * 0.62;
      targetPitch = nearestTurn(pitch) + ((event.clientY - box.top) / box.height - 0.5) * 0.5;
    }
  }

  function reset() {
    drag = undefined;
    targetYaw = nearestTurn(yaw);
    targetPitch = nearestTurn(pitch);
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  const controller = new AbortController();
  const { signal } = controller;
  canvas.addEventListener("pointerdown", down, { signal });
  canvas.addEventListener("pointermove", move, { signal });
  canvas.addEventListener("lostpointercapture", reset, { signal });
  canvas.addEventListener("pointerleave", reset, { signal });
  canvas.addEventListener(
    "webglcontextlost",
    () => {
      cancelAnimationFrame(frame);
      onReady(false);
    },
    { signal },
  );
  canvas.addEventListener("webglcontextrestored", update, { signal });
  document.addEventListener("visibilitychange", update, { signal });
  return {
    run(active: boolean) {
      running = active;
      resize();
      reset();
      update();
    },
    dispose() {
      cancelAnimationFrame(frame);
      controller.abort();
      observer.disconnect();
      model.dispose();
      renderer.dispose();
    },
  };
}

export function Sigil({ active }: { active: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const model = useRef<ReturnType<typeof attachSigil>>(undefined);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    function update() {
      if (active && !reduced.matches && canvas.current) model.current ??= attachSigil(canvas.current, setReady);
      model.current?.run(active && !reduced.matches);
      if (reduced.matches) setReady(false);
    }
    update();
    reduced.addEventListener("change", update);
    return () => reduced.removeEventListener("change", update);
  }, [active]);

  useEffect(
    () => () => {
      model.current?.dispose();
      model.current = undefined;
    },
    [],
  );

  return (
    <div aria-hidden="true" className="relative grid size-full place-items-center">
      <div className="absolute inset-0 bg-radial from-sky-400/15 via-blue-400/5 to-transparent to-70%" />
      {!ready && (
        <div className="absolute grid size-full place-items-center text-sky-100">
          <svg
            viewBox="-110 -110 220 220"
            className="absolute size-full"
            fill="none"
            stroke="currentColor"
            strokeWidth="0.35"
            aria-hidden="true"
          >
            <circle r="96" />
            {Array.from({ length: 12 }, (_, i) => (
              <path key={i} transform={`rotate(${i * 30})`} fill="currentColor" d="M0 92L2 96L0 100L-2 96Z" />
            ))}
            <circle r="90" pathLength="180" strokeWidth="3" strokeDasharray="0.05 0.95" />
            <circle r="85" />
            <ellipse rx="90" ry="64" transform="rotate(-32)" />
            <ellipse rx="74" ry="78" />
          </svg>
          <SigilMark className="absolute w-[54%]" />
        </div>
      )}
      <canvas
        ref={canvas}
        data-interactive={ready || undefined}
        className={`absolute size-full rounded-full ${ready ? "touch-pan-y cursor-grab active:cursor-grabbing" : "pointer-events-none opacity-0"}`}
      />
    </div>
  );
}
