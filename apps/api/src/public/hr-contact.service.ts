import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { HR_GROUP, hrContactConfigSchema, hrContactHistorySchema, publicHrContactSchema } from "@ttz/contracts";
import type { Prisma } from "@ttz/database";
import type { AuthUser } from "../auth/auth.types";
import { type GuildImage, GuildMediaStorageService, guildMediaUrl } from "../common/guild-media-storage.service";
import { PrismaService } from "../database/prisma.service";

const activeHr = {
  status: 1,
  isApproved: 1,
  groupMemberships: { some: { groupId: BigInt(HR_GROUP.id), group: { code: HR_GROUP.code, isActive: 1 } } },
} satisfies Prisma.UserWhereInput;
const person = { select: { id: true, name: true, guildNickname: true } } as const;
const relations = { owner: person, updater: person };
type Contact = Prisma.HrContactConfigGetPayload<{ include: typeof relations }>;

function displayName(person: { name: string | null; guildNickname: string | null }) {
  return person.guildNickname ?? person.name ?? "TTZ 成员";
}
function identity(user: Contact["owner"]) {
  return { id: user.id.toString(), displayName: displayName(user) };
}
function serialize(row: Contact) {
  return hrContactConfigSchema.parse({
    id: row.id.toString(),
    assetKey: row.assetKey,
    qrUrl: guildMediaUrl(row.assetKey),
    ownerUserId: row.ownerUserId.toString(),
    owner: identity(row.owner),
    updatedBy: identity(row.updater),
    updatedAt: row.updatedAt.toISOString(),
  });
}

@Injectable()
export class HrContactService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(GuildMediaStorageService) private readonly storage: GuildMediaStorageService,
  ) {}

  async current() {
    const row = await this.prisma.hrContactConfig.findFirst({
      where: { id: 1, owner: activeHr },
      select: { assetKey: true, owner: { select: { name: true, guildNickname: true } } },
    });
    return row
      ? publicHrContactSchema.parse({ qrUrl: guildMediaUrl(row.assetKey), ownerName: displayName(row.owner) })
      : null;
  }

  async config() {
    const row = await this.prisma.hrContactConfig.findFirst({ where: { id: 1, owner: activeHr }, include: relations });
    return row ? serialize(row) : null;
  }

  async history() {
    const rows = await this.prisma.hrContactHistory.findMany({
      orderBy: { id: "desc" },
      include: { owner: person, actor: person },
    });
    return hrContactHistorySchema.parse(
      rows.map((row) => ({
        id: row.id.toString(),
        assetKey: row.assetKey,
        qrUrl: guildMediaUrl(row.assetKey),
        owner: identity(row.owner),
        changedBy: identity(row.actor),
        changedAt: row.changedAt.toISOString(),
      })),
    );
  }

  async save(actor: AuthUser, ownerUserId: bigint, file: GuildImage) {
    const verifyOwner = async (db: Prisma.TransactionClient) => {
      const owner = await db.user.findFirst({ where: { id: ownerUserId, ...activeHr }, select: { id: true } });
      if (!owner) throw new BadRequestException("请选择已审核且在职的 HR 成员");
    };
    await verifyOwner(this.prisma);
    const assetKey = await this.storage.uploadQr(file);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await verifyOwner(tx);
        const values = { ownerUserId, assetKey, updatedBy: actor.id };
        const saved = await tx.hrContactConfig.upsert({
          where: { id: 1 },
          create: { id: 1, ...values },
          update: values,
          include: relations,
        });
        await tx.hrContactHistory.create({
          data: { assetKey, ownerUserId, changedBy: actor.id, changedAt: saved.updatedAt },
        });
        return serialize(saved);
      });
    } catch (error) {
      await this.storage.remove(assetKey).catch(() => undefined);
      throw error;
    }
  }
}
