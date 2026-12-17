"use client";

import dpsMeleeRoleIcon from "@media/roles/dps-melee.png";
import dpsRangedRoleIcon from "@media/roles/dps-ranged.png";
import healerRoleIcon from "@media/roles/healer.png";
import tankRoleIcon from "@media/roles/tank.png";
import type { ActivitySignup, Role } from "@ttz/contracts";
import { Trash2, Users } from "lucide-react";
import { CharacterVerificationBadge } from "@/components/character-identity";
import { ClassAccent } from "@/components/class-accent";
import { GameIcon } from "@/components/game-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";

export type SignupWithCharacter = ActivitySignup & {
  character: NonNullable<ActivitySignup["character"]>;
};

const roleLabels: Record<Role, string> = {
  TANK: "坦克",
  HEALER: "治疗",
  MELEE: "近战输出",
  RANGED: "远程输出",
};

const roleIcons: Record<Role, string> = {
  TANK: tankRoleIcon.src,
  HEALER: healerRoleIcon.src,
  MELEE: dpsMeleeRoleIcon.src,
  RANGED: dpsRangedRoleIcon.src,
};

const roleOrder: Role[] = ["MELEE", "RANGED", "HEALER", "TANK"];

/** 按职责展示最终确认出战名单与替补；请假不属于最终名单。 */
export function FinalRosterGrid({ signups }: { signups: ActivitySignup[] }) {
  const rostered = signups.filter(
    (signup): signup is SignupWithCharacter =>
      (signup.status === "CONFIRMED" || signup.status === "BENCH") &&
      signup.preferredRole !== null &&
      signup.character !== null,
  );
  const confirmedCount = rostered.filter((signup) => signup.status === "CONFIRMED").length;
  const substituteCount = rostered.filter((signup) => signup.status === "BENCH").length;

  return (
    <div className="flex flex-col gap-7 max-w-300 mx-auto">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">出战 {confirmedCount}</Badge>
        <Badge variant="outline">替补 {substituteCount}</Badge>
      </div>
      {roleOrder.map((role) => {
        const members = rostered
          .filter((signup) => signup.preferredRole === role)
          .sort((left, right) => {
            if (left.status !== right.status) return left.status === "CONFIRMED" ? -1 : 1;
            return left.orderIndex - right.orderIndex || left.signedUpAt.localeCompare(right.signedUpAt);
          });

        return (
          <section key={role} className="flex flex-col gap-3">
            <div className="flex items-center gap-2 border-b pb-2">
              <GameIcon src={roleIcons[role]} alt="" className="size-6 rounded object-contain" />
              <h3 className="font-semibold">{roleLabels[role]}</h3>
              <span className="text-sm text-muted-foreground">{members.length}</span>
            </div>
            {members.length ? (
              <div className="grid grid-cols-[repeat(auto-fit,minmax(7rem,7rem))] justify-start gap-x-4 gap-y-7">
                {members.map((signup) => (
                  <FinalRosterCharacterCard key={signup.id} signup={signup} />
                ))}
              </div>
            ) : (
              <p className="py-2 text-center text-sm text-muted-foreground">暂无{roleLabels[role]}成员</p>
            )}
          </section>
        );
      })}
      {!signups.some((signup) => signup.status === "CONFIRMED" || signup.status === "BENCH") ? (
        <Empty className="min-h-40 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Users />
            </EmptyMedia>
            <EmptyTitle>最终名单尚未形成</EmptyTitle>
            <EmptyDescription>负责人确认成员或安排替补后，会显示在最终名单。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
    </div>
  );
}

export function FinalRosterCharacterCard({ signup, onRemove }: { signup: SignupWithCharacter; onRemove?: () => void }) {
  const { character } = signup;
  const spec = character.availableSpecs.find((entry) => entry.id === signup.preferredSpecId);
  const wclUrl = `https://cn.warcraftlogs.com/character/id/${encodeURIComponent(character.wclId)}`;

  return (
    <HoverCard openDelay={80} closeDelay={80}>
      <HoverCardTrigger asChild>
        <div className="flex w-28 flex-col items-center gap-1.5 text-center">
          <a
            href={wclUrl}
            target="_blank"
            rel="noreferrer"
            className="group flex w-full flex-col items-center gap-2 rounded-lg px-2 py-1 text-center outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="relative block size-16 shrink-0">
              {signup.status === "BENCH" ? (
                <Badge className="pointer-events-none absolute left-1/2 top-1 z-10 -translate-x-1/2 -translate-y-1/2 border-amber-700 bg-amber-600 text-white dark:border-amber-300 dark:bg-amber-400 dark:text-amber-950">
                  替补
                </Badge>
              ) : null}
              <span
                className="absolute inset-0 rounded-full border-2 bg-background p-0.5 shadow-sm transition-transform group-hover:scale-105"
                style={{ borderColor: character.classColor ?? "var(--border)" }}
              >
                <div className="size-full overflow-hidden rounded-full">
                  {spec ? (
                    <GameIcon
                      src={spec.iconUrl}
                      alt={spec.name}
                      className="size-full rounded-full object-cover scale-110"
                    />
                  ) : (
                    <GameIcon
                      src={character.classIconUrl}
                      alt={character.className}
                      className="size-full rounded-full object-cover"
                    />
                  )}
                </div>
              </span>
              <span
                className="absolute -bottom-2 left-1/2 max-w-full -translate-x-1/2 truncate rounded-full border border-background px-2 py-0.5 text-[10px] font-medium shadow-sm"
                style={{
                  backgroundColor: character.classColor ?? undefined,
                  color: "var(--background)",
                }}
              >
                {spec?.name ?? "未指定专精"}
              </span>
            </span>
            <ClassAccent color={character.classColor}>
              <span className="block max-w-28 truncate text-sm font-semibold">{character.name}</span>
            </ClassAccent>
          </a>
        </div>
      </HoverCardTrigger>
      <HoverCardContent className="relative w-80">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <GameIcon src={character.classIconUrl} alt="" className="size-10 rounded-md" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">
                <ClassAccent color={character.classColor}>{character.name}</ClassAccent> · {character.realm}
              </p>
              <p className="truncate text-xs text-muted-foreground">{signup.memberName}</p>
            </div>
            {onRemove ? (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className="absolute top-2 right-2 text-muted-foreground hover:text-destructive"
                aria-label={`从战术安排中移除${character.name}`}
                title="从本项安排中移除"
                onClick={(event) => {
                  event.stopPropagation();
                  onRemove();
                }}
              >
                <Trash2 />
              </Button>
            ) : (
              <CharacterVerificationBadge character={character} className="ml-auto" />
            )}
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-md border p-2.5 text-xs">
            <Detail label="职业" value={character.className} />
            <Detail label="专精" value={spec?.name ?? character.activeSpecName} />
            <Detail label="职责" value={signup.preferredRole ? roleLabels[signup.preferredRole] : null} />
            <Detail label="种族" value={character.raceName} />
            <Detail label="装等" value={character.itemLevel ?? character.averageItemLevel} />
            <Detail label="状态" value={signup.status === "BENCH" ? "替补" : "已确认出战"} />
          </div>
          {signup.note ? (
            <p className="whitespace-pre-wrap text-xs text-muted-foreground">备注：{signup.note}</p>
          ) : null}
          {spec?.iconUrl ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <GameIcon src={spec.iconUrl} alt="" className="size-5 rounded" />
              本次出战专精
            </div>
          ) : null}
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}

function Detail({ label, value }: { label: string; value: string | number | null | undefined }) {
  return (
    <p className="flex min-w-0 justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="truncate text-right font-medium">{value ?? "未知"}</span>
    </p>
  );
}
