import type { bossMechanicTreeSchema } from "@ttz/contracts";
import type { MechanicDifficulty } from "./mechanic-difficulty";

export type Mechanic = (typeof bossMechanicTreeSchema._output)[number];
export type MechanicTreeNode = Mechanic & {
  children: MechanicTreeNode[];
  difficultyModes: Set<MechanicDifficulty>;
};

/** 依据父章节关系及同级顺序构建树，并自底向上汇总难度标记。 */
export function buildMechanicTree(mechanics: Mechanic[]): MechanicTreeNode[] {
  const nodes = new Map<number, MechanicTreeNode>();
  for (const mechanic of mechanics) {
    if (mechanic.sourceType === 3) continue;
    nodes.set(mechanic.id, { ...mechanic, children: [], difficultyModes: new Set() });
  }

  const roots: MechanicTreeNode[] = [];
  for (const mechanic of mechanics) {
    const node = nodes.get(mechanic.id);
    if (!node) continue;
    const parent = mechanic.parentSectionId === 0 ? undefined : nodes.get(mechanic.parentSectionId);
    if (parent) parent.children.push(node);
    else roots.push(node);
  }

  const sortSiblings = (siblings: MechanicTreeNode[]) => {
    siblings.sort((left, right) => left.orderIndex - right.orderIndex || left.id - right.id);
    for (const node of siblings) sortSiblings(node.children);
  };
  sortSiblings(roots);
  for (const root of roots) collectSubtreeDifficulties(root);
  return roots;
}

/** 保留所选难度有标记的子树，同时保留承载该子树的必要祖先节点。 */
export function filterMechanicTreeByDifficulty(
  nodes: MechanicTreeNode[],
  difficulty: MechanicDifficulty,
): MechanicTreeNode[] {
  return nodes.flatMap((node) => {
    if (!node.difficultyModes.has(difficulty)) return [];
    return [{ ...node, children: filterMechanicTreeByDifficulty(node.children, difficulty) }];
  });
}

/** 对已筛选的树做标题/说明搜索；仅保留匹配节点及其祖先路径。 */
export function filterMechanicTreeBySearch(nodes: MechanicTreeNode[], search: string): MechanicTreeNode[] {
  if (!search) return nodes;
  return nodes.flatMap((node) => {
    const children = filterMechanicTreeBySearch(node.children, search);
    const matched =
      mechanicLabel(node).toLocaleLowerCase().includes(search) || node.bodyText?.toLocaleLowerCase().includes(search);
    return matched || children.length ? [{ ...node, children }] : [];
  });
}

/** 根据来源类型显示章节标题或关联技能名。 */
export function mechanicLabel(
  mechanic: Pick<Mechanic, "id" | "title" | "spellName"> & Partial<Pick<Mechanic, "sourceType">>,
) {
  if (mechanic.sourceType === 2 || mechanic.sourceType === undefined)
    return mechanic.spellName?.trim() || mechanic.title?.trim() || `未知技能（${mechanic.id}）`;
  return mechanic.title?.trim() || `未命名章节（${mechanic.id}）`;
}

/** 汇总当前节点及全部后代文本中的难度标记；仅对全子树无标记的节点归入普通难度。 */
function collectSubtreeDifficulties(node: MechanicTreeNode): Set<MechanicDifficulty> {
  const modes = new Set<MechanicDifficulty>();
  for (const match of (node.bodyText ?? "").matchAll(/\$\[!([\d,]+)/gu)) {
    const ids = match[1]?.split(",") ?? [];
    if (ids.includes("15")) modes.add("HEROIC");
    if (ids.includes("16")) modes.add("MYTHIC");
  }

  for (const child of node.children) {
    const childModes = collectSubtreeDifficulties(child);
    if (!childModes.has("NORMAL")) {
      for (const mode of childModes) modes.add(mode);
    }
  }

  if (modes.size === 0) modes.add("NORMAL");
  node.difficultyModes = modes;
  return modes;
}
