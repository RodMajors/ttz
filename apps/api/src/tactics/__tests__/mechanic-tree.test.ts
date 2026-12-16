import type { BossMechanicTreeNode } from "@ttz/contracts";
import {
  buildMechanicTree,
  filterMechanicTreeByDifficulty,
  type Mechanic,
  mechanicLabel,
} from "@ttz/contracts/mechanic-tree";
import { describe, expect, it } from "vitest";

function mechanic(
  id: number,
  parentSectionId: number,
  orderIndex: number,
  sourceType: number,
  options: Partial<BossMechanicTreeNode> = {},
): Mechanic {
  return {
    id,
    parentSectionId,
    firstChildSectionId: 0,
    nextSiblingSectionId: 0,
    orderIndex,
    sourceType,
    title: null,
    bodyText: null,
    spellId: null,
    spellName: null,
    spellDescription: null,
    icon: null,
    inlineTextures: [],
    ...options,
  };
}

function stormMechanicFixture(): Mechanic[] {
  return [
    mechanic(35584, 0, 5, 0, { title: "第一阶段" }),
    mechanic(36611, 35584, 9, 2, { spellId: 1299960, spellName: "剧毒洪流", spellDescription: "周期性释放剧毒。" }),
    mechanic(36612, 36611, 10, 2, { spellId: 1282403, spellName: "凝结的毒液" }),
    mechanic(36614, 36612, 11, 2, { spellId: 1299838, spellName: "毒液爆裂" }),
    mechanic(36613, 36612, 12, 2, { spellId: 1282419, spellName: "烈性毒液" }),
    mechanic(36856, 35584, 13, 2, { spellId: 1299960, spellName: "剧毒洪流" }),
    mechanic(36857, 36856, 14, 2, { spellId: 1282403, spellName: "凝结的毒液" }),
    mechanic(36858, 36857, 15, 2, {
      spellId: 1299838,
      spellName: "毒液爆裂",
      bodyText: "$[!15\n在英雄难度下，毒液爆裂造成持续伤害。$]",
    }),
    mechanic(36859, 36857, 16, 2, { spellId: 1282419, spellName: "烈性毒液" }),
    mechanic(36957, 35584, 17, 2, {
      spellId: 1299960,
      spellName: "剧毒洪流",
      bodyText: "$[!16\n凝结的毒液会突变成为烈毒囊肿。$]",
    }),
    mechanic(36958, 36957, 18, 2, { spellId: 1282403, spellName: "凝结的毒液" }),
    mechanic(36959, 36958, 19, 2, {
      spellId: 1299838,
      spellName: "毒液爆裂",
      bodyText: "$[!15\n在英雄难度下，毒液爆裂造成持续伤害。$]",
    }),
    mechanic(36960, 36958, 20, 2, { spellId: 1282419, spellName: "烈性毒液" }),
    mechanic(36961, 36957, 21, 1, { title: "烈毒囊肿", bodyText: "乌拉特克的毒液突变成了实体形态。" }),
    mechanic(36962, 36961, 22, 2, { spellId: 1309174, spellName: "苛性分泌物" }),
    mechanic(36271, 35584, 23, 2, {
      spellId: 1299960,
      spellName: "剧毒洪流",
      bodyText: "$[!16\n部分凝结的毒液会折跃成为烈毒变异体。$]",
    }),
    mechanic(36615, 36271, 24, 2, { spellId: 1282403, spellName: "凝结的毒液" }),
    mechanic(36616, 36615, 25, 2, {
      spellId: 1299838,
      spellName: "毒液爆裂",
      bodyText: "$[!15\n在英雄难度下，毒液爆裂造成持续伤害。$]",
    }),
    mechanic(36610, 36615, 26, 2, { spellId: 1282419, spellName: "烈性毒液" }),
    mechanic(36941, 36271, 27, 1, { title: "烈毒变异体" }),
    mechanic(36944, 36941, 28, 2, { spellId: 1310498, spellName: "诱变毒液" }),
    mechanic(36934, 35584, 29, 2, { spellId: 1299960, spellName: "剧毒洪流" }),
    mechanic(36935, 36934, 30, 2, { spellId: 1282403, spellName: "凝结的毒液" }),
    mechanic(36936, 36935, 31, 2, {
      spellId: 1299838,
      spellName: "毒液爆裂",
      bodyText: "$[!15\n在英雄难度下，毒液爆裂造成持续伤害。$]",
    }),
    mechanic(36937, 36935, 32, 2, {
      spellId: 1282419,
      spellName: "烈性毒液",
      bodyText: "$[!16\n烈性毒液会施加污血。$]",
    }),
    mechanic(36963, 36937, 33, 2, { spellId: 1310013, spellName: "污血" }),
  ];
}

function collectNodes(
  nodes: ReturnType<typeof buildMechanicTree>[number][],
): ReturnType<typeof buildMechanicTree>[number][] {
  return nodes.flatMap((node) => [node, ...collectNodes(node.children)]);
}

describe("Boss mechanic tree difficulty branch consolidation", () => {
  it("keeps the unmarked base branch in heroic and epic while merging same-spell variants", () => {
    const tree = buildMechanicTree(stormMechanicFixture());
    const heroic = filterMechanicTreeByDifficulty(tree, "HEROIC");
    const mythic = filterMechanicTreeByDifficulty(tree, "MYTHIC");

    const heroicStorms = heroic[0]?.children.filter((node) => node.spellId === 1299960) ?? [];
    const mythicStorms = mythic[0]?.children.filter((node) => node.spellId === 1299960) ?? [];
    expect(heroicStorms).toHaveLength(1);
    expect(heroicStorms[0]?.id).toBe(36856);
    expect(mythicStorms).toHaveLength(1);
    const mythicStorm = mythicStorms[0];
    expect(mythicStorm?.id).toBe(36957);
    expect(mythicStorm?.bodyText).toContain("烈毒囊肿");
    expect(mythicStorm?.bodyText).toContain("烈毒变异体");
    expect(mythicStorm?.bodyText).not.toContain("英雄难度");
    if (mythicStorm) expect(mechanicLabel(mythicStorm)).toBe("剧毒洪流");
  });

  it("deduplicates common descendants and preserves each epic-only expansion", () => {
    const mythic = filterMechanicTreeByDifficulty(buildMechanicTree(stormMechanicFixture()), "MYTHIC");
    const nodes = collectNodes(mythic);
    const storm = nodes.find((node) => node.id === 36957);
    const spells = nodes.filter((node) => node.spellId === 1282419);

    expect(nodes.filter((node) => node.spellId === 1282403)).toHaveLength(1);
    expect(nodes.filter((node) => node.spellId === 1299838)).toHaveLength(1);
    expect(spells).toHaveLength(1);
    expect(spells[0]?.bodyText).toContain("污血");
    expect(nodes.some((node) => node.title === "烈毒囊肿")).toBe(true);
    expect(nodes.some((node) => node.title === "烈毒变异体")).toBe(true);
    expect(nodes.some((node) => node.spellId === 1309174)).toBe(true);
    expect(nodes.some((node) => node.spellId === 1310498)).toBe(true);
    expect(nodes.some((node) => node.spellId === 1310013)).toBe(true);
    expect(storm?.bodyText).toContain("周期性释放剧毒。");
  });

  it("prefers the heroic variant, falls back to base nodes, and selects base-only branches on normal", () => {
    const tree = buildMechanicTree(stormMechanicFixture());
    const heroic = filterMechanicTreeByDifficulty(tree, "HEROIC");
    const normal = filterMechanicTreeByDifficulty(tree, "NORMAL");
    const heroicNodes = collectNodes(heroic);
    const normalNodes = collectNodes(normal);

    expect(heroicNodes.some((node) => node.bodyText?.includes("英雄难度"))).toBe(true);
    expect(heroicNodes.some((node) => node.title === "烈毒囊肿")).toBe(false);
    expect(normal[0]?.children.filter((node) => node.spellId === 1299960)).toHaveLength(1);
    expect(normal[0]?.children.find((node) => node.spellId === 1299960)?.id).toBe(36611);
    expect(normalNodes.some((node) => node.bodyText?.includes("史诗难度"))).toBe(false);
    expect(normalNodes.some((node) => node.bodyText?.includes("英雄难度"))).toBe(false);
  });

  it("uses and deduplicates spell descriptions in the same difficulty-aware description", () => {
    const mechanics = stormMechanicFixture();
    const baseSpell = mechanics.find((node) => node.id === 36613);
    const epicSpell = mechanics.find((node) => node.id === 36937);
    if (!baseSpell || !epicSpell) throw new Error("Mechanic fixture is incomplete");
    baseSpell.spellDescription = "基础说明。";
    epicSpell.spellDescription = "$[!16\n史诗技能说明。$]";

    const mythic = filterMechanicTreeByDifficulty(buildMechanicTree(mechanics), "MYTHIC");
    const nodes = collectNodes(mythic);
    const spell = nodes.find((node) => node.spellId === 1282419);

    expect(spell?.bodyText).toContain("基础说明。");
    expect(spell?.bodyText).toContain("史诗技能说明。");
    expect(spell?.bodyText).not.toContain("英雄难度");
    expect(spell?.spellDescription).toBeNull();
  });
});
