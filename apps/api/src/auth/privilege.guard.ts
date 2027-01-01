import { type CanActivate, type ExecutionContext, ForbiddenException, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PrismaService } from "../database/prisma.service";
import {
  MIN_PRIVILEGE_KEY,
  PRIVILEGE_OR_GUILD_GROUP_KEY,
  type PrivilegeOrGuildGroupRequirement,
} from "./auth.decorators";
import type { AuthRequest } from "./auth.types";

@Injectable()
export class PrivilegeGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const required = this.reflector.getAllAndOverride<1 | 2>(MIN_PRIVILEGE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const alternate = this.reflector.getAllAndOverride<PrivilegeOrGuildGroupRequirement>(PRIVILEGE_OR_GUILD_GROUP_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required && !alternate) return true;
    const user = context.switchToHttp().getRequest<AuthRequest>().user;
    if (!user) {
      throw new ForbiddenException({ code: "INSUFFICIENT_PRIVILEGE", message: "当前账号无权执行此操作" });
    }
    if (required && user.privilege < required) {
      throw new ForbiddenException({ code: "INSUFFICIENT_PRIVILEGE", message: "当前账号无权执行此操作" });
    }
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const requested = !alternate?.whenQuery || isEnabled(request.query?.[alternate.whenQuery]);
    if (alternate && requested && user.privilege < alternate.level) {
      const group = await this.prisma.guildGroup.findFirst({
        where: {
          ...(alternate.groupId ? { id: BigInt(alternate.groupId) } : {}),
          code: alternate.groupCode,
          isActive: 1,
          members: { some: { userId: user.id } },
        },
        select: { id: true },
      });
      if (!group) {
        throw new ForbiddenException({ code: "GUILD_GROUP_REQUIRED", message: "当前账号缺少所需身份组" });
      }
      request.authorizedGuildGroups = Array.from(
        new Set([...(request.authorizedGuildGroups ?? []), alternate.groupCode]),
      );
    }
    return true;
  }
}

function isEnabled(value: unknown) {
  return value === true || value === "true" || value === "1";
}
