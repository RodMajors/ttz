import type { PositioningState } from "@ttz/contracts/positioning";

export type TargetKind = "pin" | "facing" | "connect" | "path-start" | "path-end";
export type TargetMode = { kind: TargetKind; sourceId: string };

export const targetGuide: Record<TargetKind, string> = {
  pin: "点击选择另一个实体来链接它",
  facing: "点击选择另一个实体来朝向它",
  connect: "点击选择另一个实体来添加连线",
  "path-start": "点击选择路径起点的目标",
  "path-end": "点击选择路径终点的目标",
};

/** 只允许连接到仍可点击的实体；位移链接另外拒绝依赖环。 */
export function canPickTarget(mode: TargetMode, target: string, states: Map<string, PositioningState>) {
  if (mode.sourceId === target) return false;
  const source = states.get(mode.sourceId);
  const chosen = states.get(target);
  if (!source || source.hidden || source.locked || !chosen || chosen.hidden || chosen.locked) return false;
  if (mode.kind === "connect")
    return (
      (source.connections?.length ?? 0) < 24 &&
      !source.connections?.some(({ targetId }) => targetId === target) &&
      !chosen.connections?.some(({ targetId }) => targetId === mode.sourceId)
    );
  if (mode.kind !== "pin") return true;
  const visited = new Set<string>();
  let next: string | undefined = target;
  while (next && !visited.has(next)) {
    if (next === mode.sourceId) return false;
    visited.add(next);
    next = states.get(next)?.pin?.targetId;
  }
  return !next;
}
