import { describe, expect, it } from "vitest";
import { mergeEncounterCreatureAssets } from "./encounter-creature-assets";

describe("mergeEncounterCreatureAssets", () => {
  it("deduplicates both sources and merges sections into the preferred creature entry", () => {
    const assets = mergeEncounterCreatureAssets(
      [
        {
          id: 20,
          journalEncounterId: 10,
          name: "召唤物",
          description: null,
          orderIndex: 4,
          creatureDisplayInfoId: 300,
          modelId: 40,
          gifAssetKey: null,
          model: { modelFileDataId: 400 },
        },
        {
          id: 21,
          journalEncounterId: 10,
          name: "召唤物",
          description: "重复记录",
          orderIndex: 6,
          creatureDisplayInfoId: 300,
          modelId: 40,
          gifAssetKey: "old.gif",
          model: { modelFileDataId: 400 },
        },
      ],
      [
        {
          id: 30,
          journalEncounterId: 10,
          sourceType: 1,
          title: "召唤物",
          bodyText: "章节描述",
          orderIndex: 2,
          iconCreatureDisplayInfoId: 301,
          modelId: 40,
          gifAssetKey: "section.gif",
          model: { modelFileDataId: 400 },
        },
        {
          id: 31,
          journalEncounterId: 10,
          sourceType: 1,
          title: "召唤物",
          bodyText: "重复章节",
          orderIndex: 3,
          iconCreatureDisplayInfoId: 301,
          modelId: 40,
          gifAssetKey: null,
          model: { modelFileDataId: 400 },
        },
        {
          id: 32,
          journalEncounterId: 10,
          sourceType: 1,
          title: "另一实体",
          bodyText: null,
          orderIndex: 1,
          iconCreatureDisplayInfoId: 302,
          modelId: 41,
          gifAssetKey: null,
          model: { modelFileDataId: 401 },
        },
      ],
    );

    expect(assets).toHaveLength(2);
    expect(assets[0]).toMatchObject({
      id: 20,
      source: "CREATURE",
      name: "召唤物",
      creatureIds: [20, 21],
      sectionIds: [30, 31],
      gifAssetKey: "old.gif",
      orderIndex: 2,
    });
    expect(assets[1]).toMatchObject({
      id: 32,
      source: "SECTION",
      name: "另一实体",
      creatureIds: [],
      sectionIds: [32],
    });
  });

  it("keeps same-name section variants separate when their display IDs differ and no creature matches", () => {
    const assets = mergeEncounterCreatureAssets(
      [],
      [
        {
          id: 30,
          journalEncounterId: 10,
          sourceType: 1,
          title: "实体",
          bodyText: null,
          orderIndex: 1,
          iconCreatureDisplayInfoId: 301,
          modelId: 40,
          gifAssetKey: null,
          model: null,
        },
        {
          id: 31,
          journalEncounterId: 10,
          sourceType: 1,
          title: "实体",
          bodyText: null,
          orderIndex: 2,
          iconCreatureDisplayInfoId: 302,
          modelId: 40,
          gifAssetKey: null,
          model: null,
        },
      ],
    );

    expect(assets.map(({ id, source }) => ({ id, source }))).toEqual([
      { id: 30, source: "SECTION" },
      { id: 31, source: "SECTION" },
    ]);
  });
});
