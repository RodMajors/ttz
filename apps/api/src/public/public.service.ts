import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  publicGuildRosterSchema,
  publicToolDirectorySchema,
  toolCategoryInputSchema,
  toolDirectoryAdminSchema,
  toolDirectoryDeleteResultSchema,
  toolDirectoryIdResultSchema,
  toolIconSourceSchema,
  toolLinkIconUploadSchema,
  toolLinkInputSchema,
} from "@ttz/contracts";
import type { AuthUser } from "../auth/auth.types";
import { assetUrl } from "../common/asset-url";
import { PrismaService } from "../database/prisma.service";
import { ToolIconStorageService } from "./tool-icon-storage.service";

@Injectable()
export class PublicService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ToolIconStorageService) private readonly toolIcons: ToolIconStorageService,
  ) {}

  async roster() {
    const users = await this.prisma.user.findMany({
      where: { status: 1, isApproved: 1, groupMemberships: { some: { groupId: 1n, group: { isActive: 1 } } } },
      orderBy: { id: "asc" },
      select: {
        characters: {
          where: { isMain: 1, isRetired: 0 },
          orderBy: { id: "desc" },
          take: 1,
          select: {
            name: true,
            activeSpecName: true,
            characterClass: { select: { name: true, color: true, specs: { select: { name: true, role: true } } } },
          },
        },
      },
    });
    return publicGuildRosterSchema.parse(
      users.flatMap(({ characters }) =>
        characters.map(({ name, activeSpecName, characterClass }) => {
          const role = activeSpecName ? characterClass.specs.find((s) => s.name === activeSpecName)?.role : null;
          return {
            name,
            activeSpecName,
            className: characterClass.name ?? "未知职业",
            classColor: characterClass.color,
            role: role === 1 ? "TANK" : role === 2 ? "HEALER" : role === 3 || role === 4 ? "DPS" : null,
          };
        }),
      ),
    );
  }

  async getPublicToolDirectory() {
    return this.getToolDirectory(false);
  }

  async getAdminToolDirectory() {
    return this.getToolDirectory(true);
  }

  async getPublicProgress() {
    const reports = await this.prisma.wclReport.findMany({
      where: { status: 2, activity: { isDeleted: 0 } },
      orderBy: { importedAt: "desc" },
      take: 10,
      include: { activity: { select: { name: true, beginAt: true } } },
    });
    return {
      source: "WCL" as const,
      region: "CN" as const,
      serverId: 569 as const,
      reports: reports.map((report) => ({
        reportCode: report.reportCode,
        activityName: report.activity.name,
        beginAt: report.activity.beginAt.toISOString(),
        summary: isRecord(report.summaryJson) ? report.summaryJson : null,
      })),
    };
  }

  private async getToolDirectory(includeInactive = false) {
    const categories = await this.prisma.toolCategory.findMany({
      where: includeInactive ? undefined : { links: { some: { isActive: 1 } } },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      include: {
        links: {
          where: includeInactive ? undefined : { isActive: 1 },
          orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        },
      },
    });
    const value = {
      categories: categories.map((category) => ({
        id: category.id.toString(),
        name: category.name,
        description: category.description,
        sortOrder: category.sortOrder,
        links: category.links.map((link) => ({
          id: link.id.toString(),
          categoryId: category.id.toString(),
          categoryName: category.name,
          name: link.name,
          url: link.url,
          description: link.description,
          iconUrl: assetUrl(link.iconAssetKey, false),
          sortOrder: link.sortOrder,
          ...(includeInactive ? { isActive: link.isActive === 1 } : {}),
        })),
      })),
    };
    return includeInactive ? toolDirectoryAdminSchema.parse(value) : publicToolDirectorySchema.parse(value);
  }

  async createToolCategory(user: AuthUser, input: unknown) {
    const value = toolCategoryInputSchema.parse(input);
    const category = await this.prisma.toolCategory.create({
      data: { ...value, createdBy: user.id, updatedBy: user.id },
    });
    return toolDirectoryIdResultSchema.parse({ id: category.id.toString() });
  }

  async updateToolCategory(user: AuthUser, categoryId: bigint, input: unknown) {
    const value = toolCategoryInputSchema.parse(input);
    const result = await this.prisma.toolCategory.updateMany({
      where: { id: categoryId },
      data: { ...value, updatedBy: user.id },
    });
    if (!result.count) throw new NotFoundException({ code: "TOOL_CATEGORY_NOT_FOUND", message: "工具分类不存在" });
    return toolDirectoryIdResultSchema.parse({ id: categoryId.toString() });
  }

  async deleteToolCategory(categoryId: bigint) {
    const category = await this.prisma.toolCategory.findUnique({
      where: { id: categoryId },
      select: { links: { select: { id: true } } },
    });
    if (!category) throw new NotFoundException({ code: "TOOL_CATEGORY_NOT_FOUND", message: "工具分类不存在" });
    if (category.links.length)
      throw new ConflictException({ code: "TOOL_CATEGORY_NOT_EMPTY", message: "请先删除或移动该分类下的网站" });
    await this.prisma.toolCategory.delete({ where: { id: categoryId } });
    return toolDirectoryDeleteResultSchema.parse({ deleted: true });
  }

  async uploadToolIcon(input: unknown) {
    const { url } = toolIconSourceSchema.parse(input);
    return toolLinkIconUploadSchema.parse(await this.toolIcons.uploadForWebsite(url));
  }

  async replaceToolLinkIcon(user: AuthUser, linkId: bigint, file: { buffer: Buffer; mimetype: string; size: number }) {
    const existing = await this.prisma.toolLink.findUnique({ where: { id: linkId }, select: { iconAssetKey: true } });
    if (!existing) throw new NotFoundException({ code: "TOOL_LINK_NOT_FOUND", message: "网站链接不存在" });
    const icon = toolLinkIconUploadSchema.parse(await this.toolIcons.uploadManual(file));
    if (!icon.iconAssetKey) throw new BadRequestException("网站图标上传失败");
    try {
      await this.prisma.toolLink.update({
        where: { id: linkId },
        data: { iconAssetKey: icon.iconAssetKey, updatedBy: user.id },
      });
    } catch (error) {
      await this.toolIcons.remove(icon.iconAssetKey).catch(() => undefined);
      throw error;
    }
    if (existing.iconAssetKey) await this.toolIcons.remove(existing.iconAssetKey);
    return icon;
  }

  async createToolLink(user: AuthUser, input: unknown) {
    const value = toolLinkInputSchema.parse(input);
    const category = await this.prisma.toolCategory.findUnique({
      where: { id: BigInt(value.categoryId) },
      select: { id: true },
    });
    if (!category) throw new NotFoundException({ code: "TOOL_CATEGORY_NOT_FOUND", message: "工具分类不存在" });
    const iconAssetKey = value.iconUrl ? publicAssetKey(value.iconUrl) : null;
    const link = await this.prisma.toolLink.create({
      data: {
        categoryId: category.id,
        name: value.name,
        url: value.url,
        description: value.description ?? null,
        sortOrder: value.sortOrder,
        iconAssetKey,
        isActive: value.isActive ? 1 : 0,
        createdBy: user.id,
        updatedBy: user.id,
      },
    });
    return toolDirectoryIdResultSchema.parse({ id: link.id.toString() });
  }

  async updateToolLink(user: AuthUser, linkId: bigint, input: unknown) {
    const value = toolLinkInputSchema.parse(input);
    const category = await this.prisma.toolCategory.findUnique({
      where: { id: BigInt(value.categoryId) },
      select: { id: true },
    });
    if (!category) throw new NotFoundException({ code: "TOOL_CATEGORY_NOT_FOUND", message: "工具分类不存在" });
    const existing = await this.prisma.toolLink.findUnique({ where: { id: linkId }, select: { iconAssetKey: true } });
    if (!existing) throw new NotFoundException({ code: "TOOL_LINK_NOT_FOUND", message: "网站链接不存在" });
    const iconAssetKey = value.iconUrl ? publicAssetKey(value.iconUrl) : null;
    await this.prisma.toolLink.update({
      where: { id: linkId },
      data: {
        categoryId: category.id,
        name: value.name,
        url: value.url,
        description: value.description ?? null,
        sortOrder: value.sortOrder,
        iconAssetKey,
        isActive: value.isActive ? 1 : 0,
        updatedBy: user.id,
      },
    });
    if (existing.iconAssetKey && existing.iconAssetKey !== iconAssetKey)
      await this.toolIcons.remove(existing.iconAssetKey);
    return toolDirectoryIdResultSchema.parse({ id: linkId.toString() });
  }

  async deleteToolLink(linkId: bigint) {
    const link = await this.prisma.toolLink.delete({ where: { id: linkId } }).catch(() => null);
    if (!link) throw new NotFoundException({ code: "TOOL_LINK_NOT_FOUND", message: "网站链接不存在" });
    if (link.iconAssetKey) await this.toolIcons.remove(link.iconAssetKey);
    return toolDirectoryDeleteResultSchema.parse({ deleted: true });
  }
}

function publicAssetKey(publicUrl: string) {
  const baseUrl = (process.env.COS_PUBLIC_BASE_URL || process.env.ASSET_BASE_URL)?.trim().replace(/\/+$/, "");
  const parsed = new URL(publicUrl);
  if (!baseUrl || parsed.origin !== new URL(baseUrl).origin) {
    throw new BadRequestException({ code: "TOOL_ICON_URL_INVALID", message: "图标必须先上传到公会 COS" });
  }
  const basePath = new URL(baseUrl).pathname.replace(/\/+$/, "");
  const path = decodeURIComponent(parsed.pathname);
  if (basePath && !path.startsWith(`${basePath}/`)) {
    throw new BadRequestException({ code: "TOOL_ICON_URL_INVALID", message: "图标必须来自公会 COS" });
  }
  return path.slice(basePath.length).replace(/^\/+/, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
