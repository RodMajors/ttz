import {
  getMechanicDifficultyMarkers,
  type MechanicDifficulty,
  type MechanicDifficultyMarker,
  mergeMechanicDescriptions,
} from "@ttz/contracts/mechanic-difficulty";
import type { BossMechanicTreeNode } from "./index.js";

export type Mechanic = BossMechanicTreeNode;
export type MechanicTreeNode = Mechanic & {
  children: MechanicTreeNode[];
  difficultyMarkers: Set<MechanicDifficultyMarker>;
};

/** 依据父章节关系及同级顺序构建原始树，并自底向上汇总整棵子树的难度标记。 */
export function buildMechanicTree(mechanics: Mechanic[]): MechanicTreeNode[] {
  const nodes = new Map<number, MechanicTreeNode>();
  for (const mechanic of mechanics) {
    if (mechanic.sourceType === 3) continue;
    nodes.set(mechanic.id, { ...mechanic, children: [], difficultyMarkers: new Set() });
  }

  const roots: MechanicTreeNode[] = [];
  for (const mechanic of mechanics) {
    const node = nodes.get(mechanic.id);
    if (!node) continue;
    const parent = mechanic.parentSectionId === 0 ? undefined : nodes.get(mechanic.parentSectionId);
    if (parent) parent.children.push(node);
    else roots.push(node);
  }

  sortSiblings(roots);
  for (const root of roots) collectSubtreeDifficultyMarkers(root);
  return roots;
}

/** 按难度收敛重复的同级技能分支，合并说明及基础/难度专属的增量子树。 */
export function filterMechanicTreeByDifficulty(
  nodes: MechanicTreeNode[],
  difficulty: MechanicDifficulty,
): MechanicTreeNode[] {
  const groups = groupSiblingVariants(nodes);
  const result: MechanicTreeNode[] = [];

  for (const candidates of groups) {
    const selected = selectDifficultyBranches(candidates, difficulty);
    if (!selected.length) continue;

    const children = filterMechanicTreeByDifficulty(
      selected.flatMap((candidate) => candidate.children),
      difficulty,
    );
    const carrier = selected[0];
    const bodyText = mergeMechanicDescriptions(
      [...selected.map((candidate) => candidate.spellDescription), ...selected.map((candidate) => candidate.bodyText)],
      difficulty,
    );
    const hadDifficultyOnlyContent = selected.some((candidate) => candidate.difficultyMarkers.size > 0);

    if (!bodyText && !children.length && hadDifficultyOnlyContent) continue;
    result.push({ ...carrier, bodyText, spellDescription: null, children });
  }

  sortSiblings(result);
  return result;
}

/** 对已收敛的树做标题/说明搜索；仅保留匹配节点及其祖先路径。 */
export function filterMechanicTreeBySearch(nodes: MechanicTreeNode[], search: string): MechanicTreeNode[] {
  if (!search) return nodes;
  return nodes.flatMap((node) => {
    const children = filterMechanicTreeBySearch(node.children, search);
    const matched = [mechanicLabel(node), node.bodyText, node.spellDescription]
      .filter(Boolean)
      .some((value) => value?.toLocaleLowerCase().includes(search));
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

/** 对同级章节按 OrderIndex/ID 稳定排序，并递归排序子级。 */
function sortSiblings(siblings: MechanicTreeNode[]) {
  siblings.sort((left, right) => left.orderIndex - right.orderIndex || left.id - right.id);
  for (const node of siblings) sortSiblings(node.children);
}

/** 对每棵子树收集 body_text 中的英雄/史诗条件。 */
function collectSubtreeDifficultyMarkers(node: MechanicTreeNode): Set<MechanicDifficultyMarker> {
  const markers = getMechanicDifficultyMarkers(node.bodyText);
  for (const child of node.children) {
    for (const marker of collectSubtreeDifficultyMarkers(child)) markers.add(marker);
  }
  node.difficultyMarkers = markers;
  return markers;
}

/** 相同父级下相同 SpellID 的技能视为难度/编辑迭代分支；其它章节按类型和标题合并候选。 */
function groupSiblingVariants(nodes: MechanicTreeNode[]): MechanicTreeNode[][] {
  const groups = new Map<string, MechanicTreeNode[]>();
  for (const node of nodes) {
    const key = variantKey(node);
    const group = groups.get(key) ?? [];
    group.push(node);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) =>
    group.sort((left, right) => left.orderIndex - right.orderIndex || left.id - right.id),
  );
}

function variantKey(node: MechanicTreeNode): string {
  if (node.sourceType === 2 && node.spellId !== null) return `spell:${node.spellId}`;
  const title = node.title?.trim().toLocaleLowerCase() ?? "";
  return title ? `title:${node.sourceType}:${title}` : `id:${node.id}`;
}

/**
 * 优先选取当前难度的标记分支，并把无难度标记的基础分支作为结构补集一起合并。
 * 这样史诗/英雄独有子树保留，普通技能与基础子项也不会从高难度手册中消失。
 */
function selectDifficultyBranches(candidates: MechanicTreeNode[], difficulty: MechanicDifficulty): MechanicTreeNode[] {
  if (candidates.length === 1) return candidates;

  const matching = candidates.filter((candidate) => matchesDifficultyBranch(candidate, difficulty));
  const base = candidates.filter((candidate) => candidate.difficultyMarkers.size === 0);
  const selected = matching.length ? [...matching, ...base] : base;
  const unique = new Map(selected.map((candidate) => [candidate.id, candidate]));
  return [...unique.values()];
}

function matchesDifficultyBranch(node: MechanicTreeNode, difficulty: MechanicDifficulty): boolean {
  if (difficulty === "NORMAL") return node.difficultyMarkers.size === 0;
  if (difficulty === "MYTHIC") return node.difficultyMarkers.has("16");
  return node.difficultyMarkers.has("15") && !node.difficultyMarkers.has("16");
}
