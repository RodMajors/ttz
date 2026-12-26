import { emptyTiptapNoteDocument, tiptapNoteDocumentSchema } from "@ttz/contracts";
import { describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../../auth/auth.types";
import type { PrismaService } from "../../database/prisma.service";
import { TacticsService } from "../tactics.service";

describe("TacticsService", () => {
  it("lists deduplicated creature and Type=1 section assets with creature rows as representatives", async () => {
    const creatureFindMany = vi.fn().mockResolvedValue([
      {
        id: 20,
        journalEncounterId: 300,
        name: "召唤物",
        description: null,
        orderIndex: 2,
        creatureDisplayInfoId: 40,
        modelId: 50,
        gifAssetKey: null,
        model: { modelFileDataId: 60 },
      },
      {
        id: 21,
        journalEncounterId: 300,
        name: "召唤物",
        description: "重复",
        orderIndex: 3,
        creatureDisplayInfoId: 40,
        modelId: 50,
        gifAssetKey: "existing.gif",
        model: { modelFileDataId: 60 },
      },
    ]);
    const sectionFindMany = vi.fn().mockResolvedValue([
      {
        id: 30,
        journalEncounterId: 300,
        sourceType: 1,
        title: "召唤物",
        bodyText: "章节描述",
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
        orderIndex: 4,
        iconCreatureDisplayInfoId: 71,
        modelId: 51,
        gifAssetKey: null,
        model: { modelFileDataId: 61 },
      },
    ]);
    const prisma = {
      bosses: { findUnique: vi.fn().mockResolvedValue({ id: 4n, journalEncounterId: 300 }) },
      gameEncounterCreature: { findMany: creatureFindMany },
      gameEncounterSection: { findMany: sectionFindMany },
    } as unknown as PrismaService;

    const result = await new TacticsService(prisma).listBossCreaturesForManagement(4n);

    expect(result).toMatchObject([
      { id: 20, source: "CREATURE", name: "召唤物", gifUrl: null, modelId: 50 },
      { id: 31, source: "SECTION", name: "可交互道具", gifUrl: null, modelId: 51 },
    ]);
    expect(creatureFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { journalEncounterId: 300 } }));
    expect(sectionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { journalEncounterId: 300, sourceType: 1 } }),
    );
  });

  it("updates GIF references on every deduplicated source row", async () => {
    const creatureUpdateMany = vi.fn().mockResolvedValue({ count: 2 });
    const sectionUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      bosses: { findUnique: vi.fn().mockResolvedValue({ id: 4n, journalEncounterId: 300 }) },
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
            gifAssetKey: null,
            model: { modelFileDataId: 60 },
          },
          {
            id: 21,
            journalEncounterId: 300,
            name: "召唤物",
            description: null,
            orderIndex: 3,
            creatureDisplayInfoId: 40,
            modelId: 50,
            gifAssetKey: null,
            model: { modelFileDataId: 60 },
          },
        ]),
        updateMany: creatureUpdateMany,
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
        ]),
        updateMany: sectionUpdateMany,
      },
      $transaction: async (callback: (tx: unknown) => unknown) =>
        callback({
          gameEncounterCreature: { updateMany: creatureUpdateMany },
          gameEncounterSection: { updateMany: sectionUpdateMany },
        }),
    } as unknown as PrismaService;

    await new TacticsService(prisma).setBossEncounterCreatureGif(4n, "CREATURE", 20, "new.gif");

    expect(creatureUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: [20, 21] }, journalEncounterId: 300 },
      data: { gifAssetKey: "new.gif" },
    });
    expect(sectionUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: [30] }, journalEncounterId: 300, sourceType: 1 },
      data: { gifAssetKey: "new.gif" },
    });
  });

  it("omits unclassified imported spells from the strategy-edit catalog", async () => {
    const spellFindMany = vi.fn().mockResolvedValue([
      {
        id: 1,
        spellId: 10,
        name: "机制",
        sourceType: "ENCOUNTER",
        classId: null,
        specId: null,
        icon: null,
        dataSource: null,
        isActive: true,
      },
      {
        id: 2,
        spellId: 11,
        name: "玩家技能",
        sourceType: "PLAYER",
        classId: 2,
        specId: null,
        icon: null,
        dataSource: null,
        isActive: true,
      },
    ]);
    const prisma = {
      strategyTaskType: { findMany: vi.fn().mockResolvedValue([]) },
      gameSpell: { findMany: spellFindMany },
    } as unknown as PrismaService;

    const result = await new TacticsService(prisma).getTaskCatalog();

    expect(result.spells.map((spell) => spell.sourceType)).toEqual(["ENCOUNTER", "PLAYER"]);
    expect(spellFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isActive: true, sourceType: { in: ["ENCOUNTER", "PLAYER"] } } }),
    );
  });

  it("accepts supported TipTap formatting and HTTPS images while rejecting HTML and insecure links", () => {
    expect(
      tiptapNoteDocumentSchema.safeParse({
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 2 },
            content: [{ type: "text", text: "阶段二", marks: [{ type: "bold" }] }],
          },
          { type: "paragraph", content: [{ type: "text", text: "机制说明" }] },
          {
            type: "bulletList",
            content: [
              { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "分散" }] }] },
            ],
          },
          {
            type: "paragraph",
            content: [
              { type: "text", text: "资料", marks: [{ type: "link", attrs: { href: "https://example.org" } }] },
            ],
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      tiptapNoteDocumentSchema.safeParse({
        type: "doc",
        content: [
          {
            type: "image",
            attrs: {
              src: "https://assets.example.org/activity-notes/5/7/image.png",
              alt: "阶段图",
              title: null,
              width: null,
              height: null,
            },
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      tiptapNoteDocumentSchema.safeParse({
        type: "doc",
        content: [{ type: "image", attrs: { src: "http://assets.example.org/image.png" } }],
      }).success,
    ).toBe(false);
    expect(
      tiptapNoteDocumentSchema.safeParse({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }],
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      tiptapNoteDocumentSchema.safeParse({ type: "doc", content: [{ type: "html", attrs: { html: "<img src=x>" } }] })
        .success,
    ).toBe(false);
  });

  it("validates the node and mark shapes emitted by the official Simple Editor template", () => {
    const result = tiptapNoteDocumentSchema.safeParse({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { textAlign: null },
          content: [
            {
              type: "text",
              text: "重点",
              marks: [
                { type: "highlight", attrs: { color: "var(--tt-color-highlight-yellow)" } },
                { type: "superscript" },
              ],
            },
          ],
        },
        { type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: "cast spell" }] },
        {
          type: "taskList",
          content: [
            {
              type: "taskItem",
              attrs: { checked: false },
              content: [
                { type: "paragraph", attrs: { textAlign: "left" }, content: [{ type: "text", text: "确认打断" }] },
              ],
            },
          ],
        },
      ],
    });

    expect(result.success).toBe(true);
  });

  it("returns active Boss strategies with current definition items", async () => {
    const bossStrategyFindMany = vi.fn().mockResolvedValue([
      {
        id: 12n,
        bossId: 4n,
        name: "团队打法",
        description: null,
        definitionItems: [
          {
            id: 20n,
            strategyId: 12n,
            kind: "ASSIGNMENT",
            orderIndex: 1,
            label: "打断分配",
            description: "第一轮",
            config: null,
            archivedAt: null,
            taskType: { id: 2, code: "INTERRUPT", label: "打断" },
            encounterSection: {
              id: 300,
              title: "暗影爆发",
              iconAssetKey: "Interface/Icons/Spell_Shadow.png",
              spellId: 500,
              spell: { name: "暗影爆发" },
            },
            playerSpell: {
              spellId: 600,
              name: "法术反制",
              icon: null,
              iconAssetKey: "Interface/Icons/Spell_Frost.png",
            },
          },
        ],
      },
    ]);
    const prisma = {
      bosses: { findUnique: vi.fn().mockResolvedValue({ id: 4n, defaultStrategyId: 12n }) },
      bossStrategy: { findMany: bossStrategyFindMany },
    } as unknown as PrismaService;
    process.env.ASSET_BASE_URL = "https://assets.example.test";

    const result = await new TacticsService(prisma).listStrategiesForBoss(4n);

    expect(result).toMatchObject([
      {
        id: "12",
        bossId: "4",
        isDefault: true,
        items: [
          {
            id: "20",
            kind: "ASSIGNMENT",
            taskType: { code: "INTERRUPT" },
            encounterSection: {
              id: 300,
              spellName: "暗影爆发",
              icon: "https://assets.example.test/Interface/Icons/Spell_Shadow.png",
            },
            playerSpell: { spellId: 600, icon: "https://assets.example.test/Interface/Icons/Spell_Frost.png" },
          },
        ],
      },
    ]);
    expect(bossStrategyFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { bossId: 4n, status: "ACTIVE" },
        include: { definitionItems: expect.objectContaining({ where: { archivedAt: null } }) },
      }),
    );
  });

  it("returns an empty mechanism list until both a mapping and applied dataset exist", async () => {
    const sectionFindMany = vi.fn();
    const prisma = {
      bosses: { findUnique: vi.fn().mockResolvedValue({ id: 4n, journalEncounterId: 300 }) },
      gameDataSyncRun: { findFirst: vi.fn().mockResolvedValue(null) },
      gameEncounterSection: { findMany: sectionFindMany },
    } as unknown as PrismaService;

    const result = await new TacticsService(prisma).searchBossMechanics(4n, { limit: 25 });

    expect(result).toEqual([]);
    expect(sectionFindMany).not.toHaveBeenCalled();
  });

  it("returns the current Boss mechanic tree without responsibility tips and resolves skill icons", async () => {
    const sections = [
      {
        id: 10,
        parentSectionId: 0,
        firstChildSectionId: 11,
        nextSiblingSectionId: 0,
        orderIndex: 0,
        sourceType: 0,
        title: "第一阶段",
        bodyText: null,
        spellId: null,
        iconAssetKey: null,
        spell: null,
      },
      {
        id: 11,
        parentSectionId: 10,
        firstChildSectionId: 0,
        nextSiblingSectionId: 0,
        orderIndex: 1,
        sourceType: 2,
        title: "原始标题",
        bodyText: "造成 $123s1 点伤害 |TInterface/Icons/Warning.blp:16|t",
        spellId: 123,
        iconAssetKey: "Interface/Icons/EncounterIcon.blp",
        spell: {
          name: "烈焰冲击",
          description: "技能说明 |TInterface/Icons/SpellDescription.blp:16|t",
          iconAssetKey: "Interface/Icons/Spell_Fire.png",
          variants: [{ iconAssetKey: "Interface/Icons/Spell_Fire_Variant.blp" }],
        },
      },
    ];
    const sectionFindMany = vi.fn().mockResolvedValue(sections);
    const prisma = {
      bosses: { findUnique: vi.fn().mockResolvedValue({ id: 4n, journalEncounterId: 300 }) },
      gameDataSyncRun: { findFirst: vi.fn().mockResolvedValue({ sourceBuild: "12.1.71401", locale: "zhCN" }) },
      gameEncounterSection: { findMany: sectionFindMany },
      gameSpell: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
    process.env.ASSET_BASE_URL = "https://assets.example.test";

    const result = await new TacticsService(prisma).getBossMechanicTree(4n);

    expect(result).toMatchObject({
      nodes: [
        { id: 10, sourceType: 0, title: "第一阶段", icon: null },
        {
          id: 11,
          sourceType: 2,
          title: "原始标题",
          spellName: "烈焰冲击",
          spellDescription: "技能说明 |TInterface/Icons/SpellDescription.blp:16|t",
          icon: "https://assets.example.test/Interface/Icons/Spell_Fire_Variant.png",
          inlineTextures: [
            { path: "Interface/Icons/Warning.blp", url: "https://assets.example.test/Interface/Icons/Warning.png" },
            {
              path: "Interface/Icons/SpellDescription.blp",
              url: "https://assets.example.test/Interface/Icons/SpellDescription.png",
            },
          ],
        },
      ],
      spellReferences: [
        {
          spellId: 123,
          name: "烈焰冲击",
          description: "技能说明 |TInterface/Icons/SpellDescription.blp:16|t",
          inlineTextures: [
            {
              path: "Interface/Icons/SpellDescription.blp",
              url: "https://assets.example.test/Interface/Icons/SpellDescription.png",
            },
          ],
        },
      ],
    });
    expect(sectionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          journalEncounterId: 300,
          sourceBuild: "12.1.71401",
          locale: "zhCN",
          sourceType: { not: 3 },
        }),
        orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
      }),
    );
  });

  it("loads recursive spellname and spelldesc references for encounter text macros", async () => {
    const findMany = vi
      .fn()
      .mockResolvedValueOnce([
        { spellId: 900, name: "引用技能", description: null },
        { spellId: 901, name: "说明技能", description: "继续引用 $@spellname902。" },
      ])
      .mockResolvedValueOnce([{ spellId: 902, name: "递归名称", description: null }]);
    const prisma = {
      bosses: { findUnique: vi.fn().mockResolvedValue({ id: 4n, journalEncounterId: 300 }) },
      gameDataSyncRun: { findFirst: vi.fn().mockResolvedValue({ sourceBuild: "12.1.71401", locale: "zhCN" }) },
      gameEncounterSection: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 10,
            parentSectionId: 0,
            firstChildSectionId: 0,
            nextSiblingSectionId: 0,
            orderIndex: 0,
            sourceType: 2,
            title: null,
            bodyText: "施放 $@spellname900：$@spelldesc901",
            spellId: 1,
            iconAssetKey: null,
            spell: { name: "技能一", description: null, iconAssetKey: null, variants: [] },
          },
        ]),
      },
      gameSpell: { findMany },
    } as unknown as PrismaService;

    const result = await new TacticsService(prisma).getBossMechanicTree(4n);

    expect(result.spellReferences).toEqual(
      expect.arrayContaining([
        { spellId: 900, name: "引用技能", description: null, inlineTextures: [] },
        { spellId: 901, name: "说明技能", description: "继续引用 $@spellname902。", inlineTextures: [] },
        { spellId: 902, name: "递归名称", description: null, inlineTextures: [] },
      ]),
    );
    expect(findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: {
          spellId: { in: [900, 901] },
          sourceBuild: "12.1.71401",
          locale: "zhCN",
        },
      }),
    );
    expect(findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ where: expect.objectContaining({ spellId: { in: [902] } }) }),
    );
  });

  it("preserves build, source type and text filters while searching the spell directory", async () => {
    const spellFindMany = vi.fn().mockResolvedValue([
      {
        id: 7,
        spellId: 900,
        name: "法术反制",
        nameSubtext: null,
        description: "打断目标施法",
        sourceType: "PLAYER",
        icon: null,
        iconAssetKey: null,
        variants: [{ iconAssetKey: "Interface/Icons/Spell_Frost.png" }],
      },
    ]);
    const prisma = {
      gameDataSyncRun: { findFirst: vi.fn().mockResolvedValue({ sourceBuild: "12.0.1.65432", locale: "zhCN" }) },
      gameSpell: { findMany: spellFindMany },
    } as unknown as PrismaService;

    const result = await new TacticsService(prisma).searchSpells({ search: "反制", sourceType: "PLAYER", limit: 20 });

    expect(result).toMatchObject([{ id: 7, spellId: 900, name: "法术反制" }]);
    expect(spellFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          sourceType: "PLAYER",
          AND: expect.arrayContaining([
            {
              OR: [{ sourceBuild: "12.0.1.65432", locale: "zhCN" }, { sourceBuild: null }],
            },
            {
              OR: [
                { name: { contains: "反制" } },
                { nameSubtext: { contains: "反制" } },
                { description: { contains: "反制" } },
              ],
            },
          ]),
        }),
        take: 20,
      }),
    );
  });

  it("returns globally imported spells as unclassified without guessing they are player skills", async () => {
    const spellFindMany = vi.fn().mockResolvedValue([
      {
        id: 8,
        spellId: 901,
        name: "无职业来源资料的法术",
        nameSubtext: null,
        description: null,
        sourceType: "UNCLASSIFIED",
        icon: null,
        iconAssetKey: null,
        variants: [],
      },
    ]);
    const prisma = {
      gameDataSyncRun: { findFirst: vi.fn().mockResolvedValue({ sourceBuild: "12.0.1.65432", locale: "zhCN" }) },
      gameSpell: { findMany: spellFindMany },
    } as unknown as PrismaService;

    const result = await new TacticsService(prisma).searchSpells({ sourceType: "UNCLASSIFIED", limit: 10 });

    expect(result).toMatchObject([{ spellId: 901, sourceType: "UNCLASSIFIED" }]);
    expect(spellFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ sourceType: "UNCLASSIFIED" }) }),
    );
  });

  it("creates a direct strategy without creating a legacy version", async () => {
    const create = vi.fn().mockResolvedValue({
      id: 10n,
      bossId: 4n,
      name: "分散方案",
      description: "说明",
      status: "ACTIVE",
      createdAt: new Date("2026-12-10T04:00:00.000Z"),
    });
    const prisma = {
      bosses: { findUnique: vi.fn().mockResolvedValue({ id: 4n }) },
      bossStrategy: { create },
    } as unknown as PrismaService;

    const result = await new TacticsService(prisma).createStrategy(4n, { name: "分散方案", description: "说明" }, 2n);

    expect(result).toEqual({
      id: "10",
      bossId: "4",
      name: "分散方案",
      description: "说明",
      status: "ACTIVE",
      createdAt: "2026-12-10T04:00:00.000Z",
    });
    expect(create).toHaveBeenCalledWith({
      data: { bossId: 4n, name: "分散方案", description: "说明", createdBy: 2n, status: "ACTIVE" },
      select: expect.any(Object),
    });
  });

  it("lists every new strategy and exposes archived definition items to management", async () => {
    const strategyFindMany = vi.fn().mockResolvedValue([
      {
        id: 10n,
        bossId: 4n,
        name: "方案",
        description: null,
        status: "ACTIVE",
        boss: {
          id: 4n,
          name: "Boss",
          icon: "Interface/Icons/Boss.png",
          defaultStrategyId: 10n,
          raids: { id: 2n, name: "团本", icon: "Interface/Icons/Raid.png" },
        },
        definitionItems: [
          {
            id: 20n,
            strategyId: 10n,
            kind: "ASSIGNMENT",
            orderIndex: 0,
            label: "已归档但保留",
            description: null,
            config: null,
            archivedAt: new Date("2026-12-10T01:00:00.000Z"),
            taskType: null,
            encounterSection: null,
            playerSpell: null,
          },
        ],
      },
    ]);
    const prisma = { bossStrategy: { findMany: strategyFindMany } } as unknown as PrismaService;
    process.env.ASSET_BASE_URL = "https://assets.example.test";

    const result = await new TacticsService(prisma).listStrategiesForManagement();

    expect(result).toMatchObject([
      {
        id: "10",
        bossId: "4",
        raidId: "2",
        isDefault: true,
        items: [{ id: "20", archivedAt: "2026-12-10T01:00:00.000Z" }],
      },
    ]);
    const query = strategyFindMany.mock.calls[0]?.[0];
    expect(query?.include?.definitionItems).toBeDefined();
    expect(query?.include?.definitionItems).not.toHaveProperty("where");
  });

  it("loads Boss strategies for a raid in one batched catalog query", async () => {
    const bossFindMany = vi.fn().mockResolvedValue([
      { id: 4n, defaultStrategyId: 11n },
      { id: 5n, defaultStrategyId: null },
    ]);
    const strategyFindMany = vi.fn().mockResolvedValue([
      {
        id: 11n,
        bossId: 4n,
        name: "默认方案",
        description: null,
        definitionItems: [],
      },
    ]);
    const prisma = {
      bosses: { findMany: bossFindMany },
      bossStrategy: { findMany: strategyFindMany },
    } as unknown as PrismaService;

    const result = await new TacticsService(prisma).listStrategiesForRaid(2n);

    expect(result).toEqual([
      {
        bossId: "4",
        strategies: [{ id: "11", bossId: "4", name: "默认方案", description: null, isDefault: true, items: [] }],
      },
      { bossId: "5", strategies: [] },
    ]);
    expect(strategyFindMany).toHaveBeenCalledTimes(1);
    expect(strategyFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { bossId: { in: [4n, 5n] }, status: "ACTIVE" } }),
    );
  });

  it("creates typed definition items without virtual participants or activity assignments", async () => {
    const create = vi.fn().mockResolvedValue({
      id: 20n,
      strategyId: 10n,
      kind: "SEQUENCE",
      orderIndex: 0,
      label: "第一轮打断",
      description: null,
      config: null,
      taskType: { id: 2, code: "INTERRUPT", label: "打断" },
      encounterSection: null,
      playerSpell: null,
      archivedAt: null,
    });
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback({
        bossStrategy: { findFirst: vi.fn().mockResolvedValue({ id: 10n, status: "ACTIVE" }) },
        bossStrategyItem: { create },
      }),
    );
    const prisma = {
      bossStrategy: { findUnique: vi.fn().mockResolvedValue({ id: 10n, status: "ACTIVE" }) },
      strategyTaskType: { findFirst: vi.fn().mockResolvedValue({ id: 2 }) },
      $transaction: transaction,
    } as unknown as PrismaService;

    const result = await new TacticsService(prisma).createStrategyItem(10n, {
      kind: "SEQUENCE",
      taskTypeId: 2,
      orderIndex: 0,
      label: "第一轮打断",
    });

    expect(result).toMatchObject({ id: "20", strategyId: "10", kind: "SEQUENCE", taskType: { code: "INTERRUPT" } });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          strategyId: 10n,
          kind: "SEQUENCE",
          taskTypeId: 2,
          label: "第一轮打断",
        }),
      }),
    );
    const createData = create.mock.calls[0]?.[0].data;
    expect(createData).not.toHaveProperty("executorSlotKey");
    expect(createData).not.toHaveProperty("signupId");
  });

  it("archives a strategy referenced by activities without deleting its references", async () => {
    const strategyUpdate = vi.fn().mockResolvedValue({ id: 10n, status: "ARCHIVED" });
    const defaultUpdate = vi.fn().mockResolvedValue({ count: 1 });
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback({
        bosses: { updateMany: defaultUpdate },
        bossStrategy: { update: strategyUpdate },
      }),
    );
    const prisma = {
      bossStrategy: { findUnique: vi.fn().mockResolvedValue({ id: 10n }) },
      $transaction: transaction,
    } as unknown as PrismaService;

    await expect(new TacticsService(prisma).setStrategyActive(10n, false)).resolves.toEqual({
      id: "10",
      status: "ARCHIVED",
    });
    expect(defaultUpdate).toHaveBeenCalledWith({
      where: { defaultStrategyId: 10n },
      data: { defaultStrategyId: null },
    });
    expect(strategyUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "ARCHIVED" } }));
  });

  it("archives a referenced strategy while retaining activity references", async () => {
    const update = vi.fn().mockResolvedValue({ id: 10n, status: "ARCHIVED" });
    const defaultUpdate = vi.fn();
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback({
        bosses: { updateMany: defaultUpdate },
        bossStrategy: { update },
      }),
    );
    const prisma = {
      bossStrategy: { findUnique: vi.fn().mockResolvedValue({ id: 10n }) },
      $transaction: transaction,
    } as unknown as PrismaService;

    await expect(new TacticsService(prisma).setStrategyActive(10n, false)).resolves.toEqual({
      id: "10",
      status: "ARCHIVED",
    });
    expect(defaultUpdate).toHaveBeenCalledWith({
      where: { defaultStrategyId: 10n },
      data: { defaultStrategyId: null },
    });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 10n }, data: { status: "ARCHIVED" } }));
  });

  it("rejects a mechanic not mapped to the strategy Boss", async () => {
    const create = vi.fn();
    const sectionFindFirst = vi.fn().mockResolvedValue(null);
    const prisma = {
      bossStrategy: { findUnique: vi.fn().mockResolvedValue({ id: 10n, status: "ACTIVE" }) },
      strategyTaskType: { findFirst: vi.fn().mockResolvedValue({ id: 2 }) },
      gameEncounterSection: { findFirst: sectionFindFirst },
      bossStrategyItem: { create },
    } as unknown as PrismaService;

    await expect(
      new TacticsService(prisma).createStrategyItem(10n, {
        kind: "ASSIGNMENT",
        taskTypeId: 2,
        encounterSectionId: 999,
        orderIndex: 0,
        label: "打断",
      }),
    ).rejects.toMatchObject({ response: { code: "STRATEGY_MECHANIC_INVALID" } });
    expect(sectionFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 999,
          encounter: expect.any(Object),
        }),
      }),
    );
    expect(create).not.toHaveBeenCalled();
  });

  it("validates positioning JSON against the canvas schema before writing", async () => {
    const create = vi.fn();
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback({
        bossStrategy: { findFirst: vi.fn().mockResolvedValue({ id: 10n, status: "ACTIVE" }) },
        bossStrategyItem: { create },
      }),
    );
    const prisma = {
      bossStrategy: { findUnique: vi.fn().mockResolvedValue({ id: 10n, status: "ACTIVE" }) },
      $transaction: transaction,
    } as unknown as PrismaService;

    await expect(
      new TacticsService(prisma).createStrategyItem(10n, {
        kind: "POSITIONING",
        orderIndex: 0,
        label: "站位",
        config: { arbitrary: true },
      }),
    ).rejects.toMatchObject({ response: { code: "STRATEGY_POSITIONING_CONFIG_INVALID" } });
    expect(create).not.toHaveBeenCalled();
  });

  it("prevents changing a configured strategy item's kind", async () => {
    const itemUpdate = vi.fn();
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback({
        bossStrategyItem: {
          findFirst: vi.fn().mockResolvedValue({
            id: 20n,
            kind: "SEQUENCE",
            archivedAt: null,
            strategy: { status: "ACTIVE" },
          }),
          update: itemUpdate,
        },
        activityStrategyTaskExecution: { count: vi.fn().mockResolvedValue(1) },
      }),
    );
    const prisma = {
      strategyTaskType: { findFirst: vi.fn().mockResolvedValue({ id: 2 }) },
      $transaction: transaction,
    } as unknown as PrismaService;

    await expect(
      new TacticsService(prisma).updateStrategyItem(10n, 20n, {
        kind: "ASSIGNMENT",
        taskTypeId: 2,
        orderIndex: 0,
        label: "改变类型",
      }),
    ).rejects.toMatchObject({ response: { code: "STRATEGY_ITEM_KIND_IN_USE" } });
    expect(itemUpdate).not.toHaveBeenCalled();
  });

  it("does not allow editing a definition item while its strategy is archived", async () => {
    const itemUpdate = vi.fn();
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback({
        bossStrategyItem: {
          findFirst: vi.fn().mockResolvedValue({
            id: 20n,
            kind: "ASSIGNMENT",
            archivedAt: null,
            strategy: { status: "ARCHIVED" },
          }),
          update: itemUpdate,
        },
      }),
    );
    const prisma = {
      strategyTaskType: { findFirst: vi.fn().mockResolvedValue({ id: 2 }) },
      $transaction: transaction,
    } as unknown as PrismaService;

    await expect(
      new TacticsService(prisma).updateStrategyItem(10n, 20n, {
        kind: "ASSIGNMENT",
        taskTypeId: 2,
        orderIndex: 0,
        label: "更新内容",
      }),
    ).rejects.toMatchObject({ response: { code: "STRATEGY_ARCHIVED" } });
    expect(itemUpdate).not.toHaveBeenCalled();
  });

  it("archives and restores items through soft state without deleting the row", async () => {
    const row = {
      id: 20n,
      strategyId: 10n,
      kind: "POSITIONING",
      orderIndex: 0,
      label: "站位",
      description: null,
      config: null,
      taskType: null,
      encounterSection: null,
      playerSpell: null,
      archivedAt: null,
    };
    const itemUpdate = vi.fn().mockResolvedValue(row);
    const archiveFindFirst = vi.fn().mockResolvedValue({ id: 20n, archivedAt: null, strategy: { status: "ACTIVE" } });
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback({
        bossStrategyItem: { findFirst: archiveFindFirst, update: itemUpdate },
        activityStrategyTaskExecution: { count: vi.fn().mockResolvedValue(0) },
      }),
    );
    const findFirst = vi.fn().mockResolvedValue({ id: 20n, archivedAt: new Date(), strategy: { status: "ACTIVE" } });
    const prisma = {
      bossStrategyItem: { findFirst, update: itemUpdate },
      $transaction: transaction,
    } as unknown as PrismaService;
    const service = new TacticsService(prisma);

    const archived = await service.archiveStrategyItem(10n, 20n);
    const restored = await service.restoreStrategyItem(10n, 20n);

    expect(archived).toMatchObject({ id: "20" });
    expect(restored).toMatchObject({ id: "20", archivedAt: null });
    expect(itemUpdate).toHaveBeenNthCalledWith(1, { where: { id: 20n }, data: { archivedAt: expect.any(Date) } });
    expect(itemUpdate).toHaveBeenNthCalledWith(2, {
      where: { id: 20n },
      data: { archivedAt: null },
      include: expect.any(Object),
    });
  });

  it("requires assigned signup IDs to belong to this activity and have a character", async () => {
    const activityFindFirst = vi.fn().mockResolvedValue({ id: 5n });
    const targetFindFirst = vi.fn().mockResolvedValue({ id: 7n });
    const itemFindFirst = vi.fn().mockResolvedValue({ id: 9n, kind: "ASSIGNMENT" });
    const signupFindMany = vi.fn().mockResolvedValue([]);
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback({
        activity: { findFirst: activityFindFirst },
        bossStrategy: { findFirst: vi.fn().mockResolvedValue({ id: 8n }) },
        activityRaidTarget: { findFirst: targetFindFirst },
        bossStrategyItem: { findFirst: itemFindFirst },
        activitySignup: { findMany: signupFindMany },
      }),
    );
    const prisma = {
      activity: {
        findFirst: vi.fn().mockResolvedValue({
          id: 5n,
          creator: 7n,
          status: 0,
          endAt: new Date("2020-01-01T00:00:00.000Z"),
          rosterLockedAt: null,
        }),
      },
      activityRaidTarget: { findFirst: vi.fn().mockResolvedValue({ id: 7n, strategyId: 8n }) },
      bossStrategyItem: { findFirst: vi.fn().mockResolvedValue({ id: 9n, kind: "ASSIGNMENT", archivedAt: null }) },
      $transaction: transaction,
    } as unknown as PrismaService;

    await expect(
      new TacticsService(prisma).saveActivityTaskExecution(
        5n,
        7n,
        9n,
        { revision: 0, notes: null, entries: [{ signupId: "42", orderIndex: 0, offsetMs: 0, occurrence: 0 }] },
        admin(),
      ),
    ).rejects.toMatchObject({ response: { code: "STRATEGY_SIGNUP_INVALID" } });
    expect(signupFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { activityId: 5n, id: { in: [42n] }, characterId: { not: null } } }),
    );
  });

  it("allows the same confirmed member to be assigned multiple times without a second roster check", async () => {
    const signupFindMany = vi.fn().mockResolvedValue([{ id: 42n }]);
    const entryCreateMany = vi.fn().mockResolvedValue({ count: 2 });
    const executionFindUniqueOrThrow = vi.fn().mockResolvedValue({
      id: 13n,
      strategyItemId: 9n,
      revision: 2,
      notes: null,
      updatedAt: new Date("2026-12-17T12:00:00.000Z"),
      entries: [],
    });
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback({
        activity: { findFirst: vi.fn().mockResolvedValue({ id: 5n }) },
        activityRaidTarget: { findFirst: vi.fn().mockResolvedValue({ id: 7n }) },
        bossStrategyItem: { findFirst: vi.fn().mockResolvedValue({ id: 9n, kind: "ASSIGNMENT", archivedAt: null }) },
        activitySignup: { findMany: signupFindMany },
        activityStrategyTaskExecution: {
          findUnique: vi.fn().mockResolvedValue({ id: 13n, revision: 1 }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: executionFindUniqueOrThrow,
        },
        activityStrategyTaskEntry: {
          deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
          createMany: entryCreateMany,
        },
      }),
    );
    const prisma = {
      activity: {
        findFirst: vi.fn().mockResolvedValue({
          id: 5n,
          creator: 7n,
          status: 1,
          endAt: new Date("2099-12-18T12:00:00.000Z"),
          rosterLockedAt: null,
        }),
      },
      activityRaidTarget: { findFirst: vi.fn().mockResolvedValue({ id: 7n, strategyId: 8n }) },
      bossStrategyItem: { findFirst: vi.fn().mockResolvedValue({ id: 9n, kind: "ASSIGNMENT" }) },
      $transaction: transaction,
    } as unknown as PrismaService;

    await new TacticsService(prisma).saveActivityTaskExecution(
      5n,
      7n,
      9n,
      {
        revision: 1,
        notes: null,
        entries: [
          { signupId: "42", orderIndex: 0, offsetMs: 0, occurrence: 0 },
          { signupId: "42", orderIndex: 1, offsetMs: 0, occurrence: 0 },
        ],
      },
      admin(),
    );

    expect(entryCreateMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({ signupId: 42n, orderIndex: 0 }),
        expect.objectContaining({ signupId: 42n, orderIndex: 1 }),
      ],
    });
    expect(signupFindMany).toHaveBeenCalledWith({
      where: { activityId: 5n, id: { in: [42n] }, characterId: { not: null } },
      select: { id: true },
    });
    // Eligibility is checked against the selected unique signup IDs once before
    // persistence; a post-write roster recheck must not reject the arrangement.
    expect(signupFindMany).toHaveBeenCalledOnce();
  });

  it("creates an independent per-user autosave draft without publishing it", async () => {
    const noteUpsert = vi.fn().mockResolvedValue({ id: 11n, revision: 0 });
    const draftCreate = vi.fn().mockResolvedValue({ draftRevision: 1 });
    const writableActivityFindFirst = vi.fn().mockResolvedValue({ id: 5n });
    const transaction = vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback({
        activity: { findFirst: writableActivityFindFirst },
        activityRaidTarget: { findFirst: vi.fn().mockResolvedValue({ id: 7n }) },
        activityBossNote: { upsert: noteUpsert },
        activityBossNoteDraft: { findUnique: vi.fn().mockResolvedValue(null), create: draftCreate },
      }),
    );
    const prisma = {
      activity: {
        findFirst: vi.fn().mockResolvedValue({
          id: 5n,
          creator: 7n,
          status: 0,
          endAt: new Date(Date.now() + 100000),
          rosterLockedAt: null,
        }),
      },
      $transaction: transaction,
    } as unknown as PrismaService;
    const document = {
      type: "doc" as const,
      content: [{ type: "paragraph" as const, content: [{ type: "text" as const, text: "先分散" }] }],
    };

    const result = await new TacticsService(prisma).saveActivityBossNoteDraft(
      5n,
      7n,
      { baseNoteRevision: 0, draftRevision: 0, content: document },
      admin(),
    );

    expect(result.draftRevision).toBe(1);
    expect(transaction).toHaveBeenCalledOnce();
    expect(writableActivityFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ OR: [{ status: 0 }, { status: 1, endAt: expect.any(Object) }] }),
      }),
    );
    expect(noteUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { targetId: 7n },
        create: expect.objectContaining({ revision: 0 }),
      }),
    );
    expect(draftCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ noteId: 11n, userId: 7n, draftRevision: 1, baseNoteRevision: 0 }),
      }),
    );
  });

  it("allows uploading a note image for an expired draft activity owned by the editor", async () => {
    const file = { buffer: Buffer.from([0xff, 0xd8, 0xff]), mimetype: "image/jpeg", size: 3 };
    const upload = vi
      .fn()
      .mockResolvedValue({ key: "activity-notes/5/7/photo.jpg", url: "https://assets.test/photo.jpg" });
    const prisma = {
      activity: {
        findFirst: vi.fn().mockResolvedValue({
          id: 5n,
          creator: 7n,
          status: 0,
          endAt: new Date("2020-01-01T00:00:00.000Z"),
          rosterLockedAt: null,
        }),
      },
      activityRaidTarget: { findFirst: vi.fn().mockResolvedValue({ id: 7n }) },
    } as unknown as PrismaService;
    const service = new TacticsService(prisma, { upload } as never);

    await expect(service.uploadActivityBossNoteImage(5n, 7n, file, admin())).resolves.toEqual({
      url: "https://assets.test/photo.jpg",
    });
    expect(upload).toHaveBeenCalledWith(5n, 7n, file);
  });

  it("restricts Boss note editing and note image uploads to administrators", async () => {
    const activityFindFirst = vi.fn().mockResolvedValue({
      id: 5n,
      creator: 7n,
      status: 0,
      endAt: new Date("2020-01-01T00:00:00.000Z"),
      rosterLockedAt: null,
    });
    const prisma = { activity: { findFirst: activityFindFirst } } as unknown as PrismaService;
    const service = new TacticsService(prisma, { upload: vi.fn() } as never);
    const ordinaryCreator = { ...admin(), privilege: 0 as const };
    const file = { buffer: Buffer.from([0xff, 0xd8, 0xff]), mimetype: "image/jpeg", size: 3 };
    const document = { type: "doc" as const, content: [{ type: "paragraph" as const }] };

    await expect(
      service.saveActivityBossNoteDraft(
        5n,
        7n,
        { baseNoteRevision: 0, draftRevision: 0, content: document },
        ordinaryCreator,
      ),
    ).rejects.toMatchObject({ response: { code: "BOSS_NOTE_ADMIN_ONLY" } });
    await expect(
      service.commitActivityBossNote(5n, 7n, { baseNoteRevision: 0, draftRevision: 1 }, ordinaryCreator),
    ).rejects.toMatchObject({ response: { code: "BOSS_NOTE_ADMIN_ONLY" } });
    await expect(service.deleteActivityBossNoteDraft(5n, 7n, 1, ordinaryCreator)).rejects.toMatchObject({
      response: { code: "BOSS_NOTE_ADMIN_ONLY" },
    });
    await expect(service.uploadActivityBossNoteImage(5n, 7n, file, ordinaryCreator)).rejects.toMatchObject({
      response: { code: "BOSS_NOTE_ADMIN_ONLY" },
    });
    expect(activityFindFirst).toHaveBeenCalledTimes(4);
  });

  it("materializes the empty official note and includes only the requesting user's draft", async () => {
    const prisma = {
      activity: {
        findFirst: vi.fn().mockResolvedValue({
          id: 5n,
          creator: 7n,
          status: 1,
          endAt: new Date(Date.now() + 100000),
          rosterLockedAt: null,
        }),
      },
      activityRaidTarget: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 7n,
            boss: { id: 4n, name: "Boss" },
            strategy: {
              id: 8n,
              name: "默认打法",
              definitionItems: [],
            },
          },
        ]),
      },
      activityStrategyTaskExecution: { findMany: vi.fn().mockResolvedValue([]) },
      activityBossNote: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const result = await new TacticsService(prisma).getActivityExecution(5n, admin());

    expect(result).toEqual([
      expect.objectContaining({
        targetId: "7",
        strategyId: "8",
        items: [],
        note: expect.objectContaining({ id: null, revision: 0, content: emptyTiptapNoteDocument, draft: null }),
      }),
    ]);
  });

  it("returns Boss notes as read-only and omits personal drafts for non-administrators", async () => {
    const noteFindMany = vi.fn().mockResolvedValue([]);
    const prisma = {
      activity: {
        findFirst: vi.fn().mockResolvedValue({
          id: 5n,
          creator: 7n,
          status: 1,
          endAt: new Date(Date.now() + 100000),
          rosterLockedAt: null,
        }),
      },
      activityRaidTarget: {
        findMany: vi.fn().mockResolvedValue([{ id: 7n, boss: { id: 4n, name: "Boss" }, strategy: null }]),
      },
      activityStrategyTaskExecution: { findMany: vi.fn().mockResolvedValue([]) },
      activityBossNote: { findMany: noteFindMany },
    } as unknown as PrismaService;

    const result = await new TacticsService(prisma).getActivityExecution(5n, {
      ...admin(),
      id: 8n,
      privilege: 0,
    });

    expect(result[0]?.note).toMatchObject({ canEdit: false, draft: null });
    expect(noteFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ include: expect.objectContaining({ drafts: false }) }),
    );
  });

  it("keeps the task execution and notes visible when a roster change invalidates an old assignment", async () => {
    const prisma = {
      activity: {
        findFirst: vi.fn().mockResolvedValue({
          id: 5n,
          creator: 7n,
          status: 1,
          endAt: new Date(Date.now() + 100000),
          rosterLockedAt: null,
        }),
      },
      activityRaidTarget: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 7n,
            boss: { id: 4n, name: "Boss" },
            strategy: {
              id: 8n,
              name: "默认打法",
              definitionItems: [
                {
                  id: 9n,
                  strategyId: 8n,
                  kind: "ASSIGNMENT",
                  orderIndex: 0,
                  label: "打断",
                  description: null,
                  config: null,
                  taskType: null,
                  encounterSection: null,
                  playerSpell: null,
                  archivedAt: null,
                },
              ],
            },
          },
        ]),
      },
      activityStrategyTaskExecution: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 13n,
            targetId: 7n,
            strategyItemId: 9n,
            revision: 4,
            notes: "保留本场备注",
            updatedAt: new Date("2026-12-17T12:00:00.000Z"),
            entries: [{ signupId: 42n }],
          },
        ]),
      },
      activityBossNote: { findMany: vi.fn().mockResolvedValue([]) },
      activitySignup: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;

    const result = await new TacticsService(prisma).getActivityExecution(5n, admin());

    expect(result[0]?.items[0]?.execution).toMatchObject({
      id: "13",
      revision: 4,
      notes: "保留本场备注",
      entries: [],
    });
  });
});

function admin(): AuthUser {
  return {
    id: 7n,
    name: "管理员",
    wxNickname: null,
    guildNickname: null,
    privilege: 1,
    isApproved: true,
    profileComplete: true,
    status: 1,
  };
}
