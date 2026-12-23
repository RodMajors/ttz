"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type Swatch = { name: string; color?: string | null };
type HSV = { h: number; s: number; v: number };
const HEX = /^#?[\da-f]{6}$/i;
const PRESETS = [
  "#ffffff",
  "#111827",
  "#ef4444",
  "#f97316",
  "#fbbf24",
  "#22c55e",
  "#14b8a6",
  "#38bdf8",
  "#6366f1",
  "#d946ef",
];

function fromHex(hex: string): HSV {
  const raw = Number.parseInt(hex.replace("#", ""), 16);
  const [r, g, b] = [raw >> 16, (raw >> 8) & 255, raw & 255].map((n) => n / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = !d ? 0 : 60 * (max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d);
  return { h: (h + 360) % 360, s: max ? d / max : 0, v: max };
}

function toHex({ h, s, v }: HSV) {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))))
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

/** 小尺寸十六进制输入和 HSV/透明度调色盘，并复用游戏职业色。 */
export function ColorPicker({
  label,
  value,
  opacity,
  colors = [],
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  opacity?: number;
  colors?: Swatch[];
  disabled?: boolean;
  onChange: (color: string, opacity: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [hsv, setHsv] = useState(() => fromHex(value));
  const [alpha, setAlpha] = useState(opacity ?? 1);
  const [hex, setHex] = useState(value);
  const paint = (next: HSV) => {
    setHsv(next);
    setHex(toHex(next));
  };
  const setPlane = (event: React.PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.max(0, Math.min(1, n));
    return {
      ...hsv,
      s: clamp((event.clientX - box.left) / box.width),
      v: clamp(1 - (event.clientY - box.top) / box.height),
    };
  };
  const swatches = (items: Swatch[]) => (
    <div className="grid grid-cols-7 gap-1.5">
      {items
        .filter(({ color }) => color && HEX.test(color))
        .map(({ name, color }) => (
          <Tooltip key={name}>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={name}
                className="aspect-square rounded-sm border focus-visible:ring-2 focus-visible:ring-ring"
                style={{ backgroundColor: color ?? undefined }}
                onClick={() => {
                  const next = color as string;
                  paint(fromHex(next));
                  onChange(next, alpha);
                }}
              />
            </TooltipTrigger>
            <TooltipContent side="top">{name}</TooltipContent>
          </Tooltip>
        ))}
    </div>
  );

  return (
    <Popover
      open={open}
      onOpenChange={(show) => {
        if (show) {
          setHsv(fromHex(value));
          setHex(value);
          setAlpha(opacity ?? 1);
        }
        setOpen(show);
      }}
    >
      <div className="relative min-w-0 flex-1">
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label={`${label}调色盘`}
            className="absolute inset-y-1 left-1 aspect-square rounded-sm border focus-visible:ring-2 focus-visible:ring-ring"
            style={{ backgroundColor: value, opacity: opacity ?? 1 }}
          />
        </PopoverTrigger>
        <Input
          aria-label={label}
          key={value}
          disabled={disabled}
          defaultValue={value}
          maxLength={7}
          className="h-6 min-w-0 rounded-sm pr-1 pl-6 font-mono text-xs md:text-xs"
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          onBlur={(event) => {
            const raw = event.currentTarget.value.trim();
            if (!HEX.test(raw)) {
              event.currentTarget.value = value;
              return;
            }
            const next = `#${raw.replace(/^#/, "").toLowerCase()}`;
            if (next !== value.toLowerCase()) onChange(next, opacity ?? 1);
          }}
        />
      </div>
      <PopoverContent
        side="left"
        align="center"
        collisionPadding={8}
        aria-label={label}
        className="max-h-(--radix-popover-content-available-height) w-64 gap-2 overflow-y-auto rounded-sm p-2"
      >
        <div className="flex items-start gap-2">
          <button
            type="button"
            aria-label="饱和度与明度，方向键调整"
            className="relative h-48 min-h-48 flex-1 touch-none rounded-sm border-0 p-0 text-left"
            style={{
              background: `linear-gradient(0deg,#000,transparent),linear-gradient(90deg,#fff,hsl(${hsv.h} 100% 50%))`,
            }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              paint(setPlane(event));
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) paint(setPlane(event));
            }}
            onPointerUp={(event) => {
              const next = setPlane(event);
              paint(next);
              onChange(toHex(next), alpha);
            }}
            onKeyDown={(event) => {
              const delta: Record<string, [number, number]> = {
                ArrowLeft: [-0.02, 0],
                ArrowRight: [0.02, 0],
                ArrowDown: [0, -0.02],
                ArrowUp: [0, 0.02],
              };
              const d = delta[event.key];
              if (!d) return;
              event.preventDefault();
              const next = {
                ...hsv,
                s: Math.max(0, Math.min(1, hsv.s + d[0])),
                v: Math.max(0, Math.min(1, hsv.v + d[1])),
              };
              paint(next);
              onChange(toHex(next), alpha);
            }}
          >
            <span
              className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow"
              style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }}
            />
          </button>
          {opacity !== undefined && (
            <div
              className="relative h-48 min-h-48 w-5 shrink-0 self-start rounded-sm"
              style={{ background: "repeating-conic-gradient(#bbb 0% 25%,#fff 0% 50%) 0/8px 8px" }}
            >
              <div
                className="absolute inset-0 rounded-sm"
                style={{ background: `linear-gradient(${hex},transparent)` }}
              />
              <input
                aria-label="不透明度"
                type="range"
                min="0"
                max="100"
                value={Math.round(alpha * 100)}
                className="relative h-48 min-h-48 w-5 cursor-ns-resize appearance-none bg-transparent [writing-mode:vertical-lr] [direction:rtl] [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:bg-white"
                onChange={(event) => {
                  const next = Number(event.target.value) / 100;
                  setAlpha(next);
                  onChange(hex, next);
                }}
              />
            </div>
          )}
        </div>
        <input
          aria-label="色相"
          type="range"
          min="0"
          max="359"
          value={Math.round(hsv.h)}
          className="h-3 w-full cursor-ew-resize appearance-none rounded-sm bg-[linear-gradient(90deg,red,yellow,lime,cyan,blue,magenta,red)] [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:bg-white"
          onChange={(event) => {
            const next = { ...hsv, h: Number(event.target.value) };
            paint(next);
            onChange(toHex(next), alpha);
          }}
        />
        <p className="text-xs text-muted-foreground">预设颜色</p>
        {swatches(PRESETS.map((color) => ({ name: color, color })))}
        {colors.length > 0 && (
          <>
            <p className="text-xs text-muted-foreground">职业颜色</p>
            {swatches(colors)}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
