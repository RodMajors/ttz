import type { PositioningFreeBoardInput } from "@ttz/contracts/positioning";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../../auth/auth.types";
import type { PrismaService } from "../../database/prisma.service";
import { createPositioningDocument } from "../service/legacy-positioning";
import { PositioningService } from "../service/positioning.service";

const viewer: AuthUser = {
  id: 11n,
  name: "测试成员",
  wxNickname: null,
  guildNickname: null,
  privilege: 0,
  isApproved: true,
  profileComplete: true,
  status: 1,
};
const baseUrl = process.env.ASSET_BASE_URL;
afterEach(() => {
  if (baseUrl === undefined) delete process.env.ASSET_BASE_URL;
  else process.env.ASSET_BASE_URL = baseUrl;
});

function setup() {
  const create = vi.fn().mockResolvedValue({ id: "test-board" });
  const db = {
    positioningBoard: {
      create,
      findUnique: vi.fn().mockResolvedValue({
        item: null,
        activityTargetId: null,
        ownerUserId: 12n,
      }),
    },
    bosses: { findFirst: vi.fn().mockResolvedValue({ id: 7n }) },
    classes: { findMany: vi.fn().mockResolvedValue([{ id: 1, name: "战士", specs: [] }]) },
    positioningMapVersion: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const prisma = { ...db, $transaction: (fn: (client: typeof db) => unknown) => fn(db) };
  const service = new PositioningService(prisma as unknown as PrismaService);
  const input: PositioningFreeBoardInput = {
    raidId: "1",
    bossId: "7",
    title: "自由站位",
    document: createPositioningDocument(null),
  };
  return { create, db, service, input };
}

describe("自由站位", () => {
  it("首次正式保存时只绑定所选 Boss，固定最新的可用底图", async () => {
    process.env.ASSET_BASE_URL = "https://assets.example.test";
    const { create, db, service, input } = setup();
    db.positioningMapVersion.findMany.mockResolvedValue([
      { id: 3n, objectKey: "positioning/maps/invalid.png", width: 1200, height: 10 },
      { id: 2n, objectKey: "positioning/maps/valid.png", width: 1200, height: 800 },
    ]);
    await expect(service.openFree(input, viewer)).resolves.toEqual({ id: "test-board" });
    expect(db.bosses.findFirst).toHaveBeenCalledWith({ where: { id: 7n, raid_id: 1n }, select: { id: true } });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        scopeKey: expect.stringMatching(/^F:/),
        raidId: 1n,
        bossId: 7n,
        ownerUserId: viewer.id,
        documentJson: expect.objectContaining({
          frames: [expect.objectContaining({ mapVersionId: "2", aspect: 1.5 })],
        }),
      }),
      select: { id: true },
    });
    expect(create.mock.calls[0][0].data).not.toHaveProperty("strategyItemId");
  });

  it("拒绝为其他团本的 Boss 建立站位板", async () => {
    const { create, db, service, input } = setup();
    db.bosses.findFirst.mockResolvedValue(null);
    await expect(service.openFree(input, viewer)).rejects.toMatchObject({ status: 404 });
    expect(create).not.toHaveBeenCalled();
  });

  it("拒绝给职业图元绑定其他职业的专精", async () => {
    const { create, service, input } = setup();
    const id = "458bc668-a2c7-4e84-9dd5-4db81777f7e9";
    input.document.entities.push({
      id,
      kind: "CLASS",
      classId: 1,
      specId: 123,
      name: "测试专精",
      iconUrl: null,
      settings: { width: 70, height: 70, marker: null },
    });
    input.document.frames[0].states.push({
      entityId: id,
      x: 0.5,
      y: 0.5,
      rotationDeg: 0,
      opacity: 1,
      locked: false,
      color: "#ffffff",
      label: "",
    });
    await expect(service.openFree(input, viewer)).rejects.toThrow("专精不属于此职业");
    expect(create).not.toHaveBeenCalled();
  });

  it("非创建者且非管理员时不可保存自由站位", async () => {
    const { service, input } = setup();
    await expect(
      service.save("test-board", { document: input.document, title: input.title, expectedRevision: 1 }, viewer),
    ).rejects.toMatchObject({ status: 403 });
  });
});
