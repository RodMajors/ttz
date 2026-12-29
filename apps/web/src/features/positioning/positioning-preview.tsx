"use client";

import type { PositioningBoard } from "@ttz/contracts/positioning";
import { useId } from "react";
import { logicalHeight } from "./geometry";
import {
  attachedMarkerSize,
  creatureFacing,
  dashArray,
  entityIcon,
  entityName,
  iconCrop,
  isIcon,
  isRoundIcon,
  labelLayout,
  linePath,
  markerOf,
  regionPath,
  resolveScene,
  sceneConnections,
  withAlpha,
} from "./scene";

/** 活动页 SVG 使用和交互画布相同的几何、关系、可见性和覆盖顺序。 */
export function PositioningPreview({ board }: { board: PositioningBoard }) {
  const grid = useId();
  const aspect = board.map ? board.map.width / board.map.height : board.document.frames[0].aspect;
  const width = logicalHeight * aspect;
  const scene = resolveScene(board.document);
  return (
    <svg
      role="img"
      aria-label={board.title}
      viewBox={`0 0 ${width} ${logicalHeight}`}
      className="mx-auto max-h-80 w-full rounded-md bg-slate-950"
    >
      <defs>
        <pattern id={grid} width="50" height="50" patternUnits="userSpaceOnUse">
          <path d="M50 0H0V50" stroke="#334155" strokeWidth="1.5" fill="none" />
        </pattern>
      </defs>
      <rect width={width} height={logicalHeight} fill="#111827" />
      {board.map?.url ? (
        <image href={board.map.url} width={width} height={logicalHeight} preserveAspectRatio="xMidYMid meet" />
      ) : (
        <rect width={width} height={logicalHeight} fill={`url(#${grid})`} />
      )}
      {sceneConnections(scene, width).map(({ key, from, to, dash, color, opacity, width }) => (
        <line
          key={key}
          x1={from.x}
          y1={from.y}
          x2={to.x}
          y2={to.y}
          stroke={color ?? "#7dd3fc"}
          strokeOpacity={opacity ?? 1}
          strokeWidth={width ?? 3}
          strokeDasharray={dashArray(dash)?.join(" ")}
          strokeLinecap="round"
        />
      ))}
      {scene
        .filter(({ state }) => !state.hidden)
        .map(({ entity, state }) => {
          const player = board.placedCharacters[entity.id];
          const icon = entityIcon(entity, player, board.worldMarkers);
          const marker = board.worldMarkers.find(({ number }) => number === markerOf(entity, state))?.iconUrl;
          const size = "width" in entity.settings ? entity.settings : { width: 0, height: 0 };
          const round = isRoundIcon(entity, state);
          const clip = `${grid}-${entity.id}`;
          const text = labelLayout(entity, state, player?.color);
          const zoom = entity.kind === "CREATURE" || entity.kind === "WORLD_MARKER" ? 1 : 1 / (1 - 2 * iconCrop);
          const markerSize = attachedMarkerSize(size.width);
          const facing = entity.kind === "CREATURE" ? creatureFacing(entity) : null;
          const classRing =
            entity.kind === "CLASS"
              ? state.labelStyle?.color
              : entity.kind === "SPEC"
                ? entity.classColor
                : entity.kind === "PLAYER"
                  ? player?.color
                  : null;
          return (
            <g
              key={entity.id}
              opacity={state.opacity}
              transform={`translate(${state.x * width} ${state.y * logicalHeight}) rotate(${state.rotationDeg})`}
            >
              {(entity.kind === "CIRCLE" ||
                entity.kind === "RECTANGLE" ||
                entity.kind === "CONE" ||
                entity.kind === "TRIANGLE") && (
                <>
                  <path
                    d={regionPath(entity)}
                    fill={entity.settings.fillEnabled === false ? "none" : (entity.settings.fillColor ?? state.color)}
                    fillOpacity={entity.settings.fillOpacity}
                    stroke={
                      entity.settings.strokeEnabled === false ? "none" : (entity.settings.strokeColor ?? state.color)
                    }
                    strokeOpacity={entity.settings.strokeOpacity ?? 1}
                    strokeWidth={entity.settings.strokeEnabled === false ? 0 : entity.settings.strokeWidth}
                    strokeDasharray={dashArray(entity.settings.dash)?.join(" ")}
                  />
                  {entity.kind === "CIRCLE" && entity.settings.center && (
                    <circle r={entity.settings.center.size / 2} fill={entity.settings.center.color} />
                  )}
                </>
              )}
              {entity.kind === "PATH" && (
                <>
                  {entity.settings.outlineWidth ? (
                    <path
                      d={linePath(entity)}
                      fill="none"
                      stroke={entity.settings.outlineColor ?? "#111827"}
                      strokeWidth={entity.settings.strokeWidth + 2 * entity.settings.outlineWidth}
                      strokeDasharray={dashArray(entity.settings.dash)?.join(" ")}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : null}
                  <path
                    d={linePath(entity)}
                    fill="none"
                    stroke={state.color}
                    strokeWidth={entity.settings.strokeWidth}
                    strokeDasharray={dashArray(entity.settings.dash)?.join(" ")}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              )}
              {facing && (
                <g opacity={facing.opacity}>
                  {!facing.hidden && (
                    <path d={facing.ring} stroke={facing.color} strokeWidth="5" strokeLinecap="round" fill="none" />
                  )}
                  {!facing.hidePointer && <path d={facing.pointer} fill={facing.color} />}
                </g>
              )}
              {isIcon(entity) && (
                <g
                  transform={entity.kind === "CREATURE" ? `rotate(${-state.rotationDeg})` : undefined}
                  clipPath={`url(#${clip})`}
                >
                  <defs>
                    <clipPath id={clip}>
                      {round ? (
                        <ellipse rx={size.width / 2} ry={size.height / 2} />
                      ) : (
                        <rect x={-size.width / 2} y={-size.height / 2} width={size.width} height={size.height} />
                      )}
                    </clipPath>
                  </defs>
                  {entity.kind === "CREATURE" && !entity.settings.transparentBackground && (
                    <ellipse
                      rx={size.width / 2}
                      ry={size.height / 2}
                      fill={entity.settings.backgroundColor ?? "#000000"}
                    />
                  )}
                  {icon ? (
                    <image
                      href={icon}
                      x={(-size.width * zoom) / 2}
                      y={(-size.height * zoom) / 2}
                      width={size.width * zoom}
                      height={size.height * zoom}
                      preserveAspectRatio="none"
                    />
                  ) : (
                    <text y="7" textAnchor="middle" fill="#ffffff" fontSize="18">
                      {entityName(entity, player, board.worldMarkers).slice(0, 4)}
                    </text>
                  )}
                  {entity.kind === "CREATURE" && (
                    <ellipse
                      rx={Math.max(0, size.width / 2 - 0.5)}
                      ry={Math.max(0, size.height / 2 - 0.5)}
                      fill="none"
                      stroke="#000000"
                      strokeWidth="1"
                    />
                  )}
                </g>
              )}
              {classRing && (entity.kind === "CLASS" || entity.kind === "SPEC" || entity.kind === "PLAYER") && (
                <ellipse
                  rx={Math.max(0, size.width / 2 - 1)}
                  ry={Math.max(0, size.height / 2 - 1)}
                  fill="none"
                  stroke={classRing}
                  strokeWidth="2"
                />
              )}
              {entity.kind !== "WORLD_MARKER" && marker && (
                <svg
                  aria-hidden="true"
                  x={-size.width / 2}
                  y={-size.height / 2}
                  width={markerSize}
                  height={markerSize}
                  viewBox="0 0 1 1"
                  overflow="hidden"
                >
                  <image href={marker} x={0} y={0} width={1} height={1} preserveAspectRatio="none" />
                </svg>
              )}
              {state.label && (
                <text
                  x={text.x}
                  y={text.y}
                  opacity={text.opacity}
                  textAnchor={text.align === "CENTER" ? "middle" : text.align === "RIGHT" ? "end" : "start"}
                  dominantBaseline={
                    text.vertical === "MIDDLE"
                      ? "middle"
                      : text.vertical === "BOTTOM"
                        ? "text-after-edge"
                        : "text-before-edge"
                  }
                  fontFamily={text.fontFamily}
                  fontSize={text.size}
                  fill={text.color}
                  stroke={text.strokeColor}
                  strokeOpacity={text.strokeOpacity}
                  strokeWidth={text.strokeWidth}
                  paintOrder="stroke"
                  style={
                    text.shadowBlur
                      ? {
                          filter: `drop-shadow(0 0 ${text.shadowBlur}px ${withAlpha(text.shadowColor, text.shadowOpacity)})`,
                        }
                      : undefined
                  }
                >
                  {state.label}
                </text>
              )}
            </g>
          );
        })}
    </svg>
  );
}
