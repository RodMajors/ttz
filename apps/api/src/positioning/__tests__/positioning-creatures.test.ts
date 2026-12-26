import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../../database/prisma.service";
import { PositioningService } from "../service/positioning.service";

describe("PositioningService creature assets", () => {
  it("returns merged creature and Type=1 section assets with source identifiers", async () => {
    const prisma = {
      bosses: { findUnique: vi.fn().mockResolvedValue({ journalEncounterId: 300 }) },
      gameEncounterCreature: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 20,
            journalEncounterId: 300,
            name: "召唤物",
            description: null,
            orderIndex: 2,
            creatureDisplayInfoId: 40,
            modelId: 50,
            gifAssetKey: "creature.gif",
            model: { modelFileDataId: 60 },
          },
        ]),
      },
      gameEncounterSection: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 30,
            journalEncounterId: 300,
            sourceType: 1,
            title: "召唤物",
            bodyText: null,
            orderIndex: 1,
            iconCreatureDisplayInfoId: 70,
            modelId: 50,
            gifAssetKey: null,
            model: { modelFileDataId: 60 },
          },
          {
            id: 31,
            journalEncounterId: 300,
            sourceType: 1,
            title: "可交互道具",
            bodyText: null,
            orderIndex: 3,
            iconCreatureDisplayInfoId: 71,
            modelId: 51,
            gifAssetKey: null,
            model: { modelFileDataId: 61 },
          },
        ]),
      },
    } as unknown as PrismaService;

    const assets = await new PositioningService(prisma).listCreatures(4n);

    expect(assets).toMatchObject([
      { id: 20, source: "CREATURE", name: "召唤物", modelId: 50 },
      { id: 31, source: "SECTION", name: "可交互道具", modelId: 51 },
    ]);
    expect(assets[0].gifUrl).toBeNull();
  });
});
