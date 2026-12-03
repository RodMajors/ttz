"use client";

import dpsMeleeRoleIcon from "@media/roles/dps-melee.png";
import dpsRangedRoleIcon from "@media/roles/dps-ranged.png";
import healerRoleIcon from "@media/roles/healer.png";
import tankRoleIcon from "@media/roles/tank.png";
import type { ActivitySignup, Role } from "@ttz/contracts";
import { CalendarOff, Users } from "lucide-react";
import { CharacterVerificationBadge } from "@/components/character-identity";
import { ClassAccent } from "@/components/class-accent";
import { GameIcon } from "@/components/game-icon";
import { Badge } from "@/components/ui/badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";

type SignupWithCharacter = ActivitySignup & {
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

/** Renders confirmed members and substitutes in role groups, with leave records kept separate. */
export function FinalRosterGrid({ signups, myUserId }: { signups: ActivitySignup[]; myUserId: string | null }) {
  const rostered = signups.filter(
    (signup): signup is SignupWithCharacter =>
      (signup.status === "CONFIRMED" || signup.status === "BENCH") &&
      signup.preferredRole !== null &&
      signup.character !== null,
  );
  const leaves = signups.filter((signup) => signup.status === "LEAVE");
  const confirmedCount = rostered.filter((signup) => signup.status === "CONFIRMED").length;
  const substituteCount = rostered.filter((signup) => signup.status === "BENCH").length;

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">出战 {confirmedCount}</Badge>
        <Badge variant="outline">替补 {substituteCount}</Badge>
        <Badge variant="outline">请假 {leaves.length}</Badge>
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
              <div className="grid grid-cols-2 justify-items-center gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {members.map((signup) => (
                  <RosterCharacter key={signup.id} signup={signup} isOwn={signup.userId === myUserId} />
                ))}
              </div>
            ) : (
              <p className="py-2 text-center text-sm text-muted-foreground">暂无{roleLabels[role]}成员</p>
            )}
          </section>
        );
      })}
      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-2 border-b pb-2">
          <CalendarOff className="size-5 text-muted-foreground" />
          <h3 className="font-semibold">请假</h3>
          <span className="text-sm text-muted-foreground">{leaves.length}</span>
        </div>
        {leaves.length ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {leaves.map((signup) => (
              <div key={signup.id} className="flex min-w-0 items-start gap-3 rounded-lg border bg-muted/20 p-3">
                <GameIcon src={signup.member.avatar} alt="" className="size-9 rounded-full" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{signup.memberName}</p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">
                    {signup.leaveReason || "已提交请假"}
                  </p>
                </div>
                {signup.userId === myUserId ? <Badge variant="secondary">我</Badge> : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="py-2 text-center text-sm text-muted-foreground">暂无请假成员</p>
        )}
      </section>
      {!signups.some(
        (signup) => signup.status === "CONFIRMED" || signup.status === "BENCH" || signup.status === "LEAVE",
      ) ? (
        <Empty className="min-h-40 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Users />
            </EmptyMedia>
            <EmptyTitle>最终名单尚未形成</EmptyTitle>
            <EmptyDescription>确认成员或收到请假后，会分别显示在对应分区。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
    </div>
  );
}

function RosterCharacter({ signup, isOwn }: { signup: SignupWithCharacter; isOwn: boolean }) {
  const { character } = signup;
  const spec = character.availableSpecs.find((entry) => entry.id === signup.preferredSpecId);
  const statusLabel =
    signup.status === "BENCH"
      ? signup.signupIntent === "SIGNUP"
        ? "团长安排替补"
        : "本人报名替补"
      : signup.signupIntent === "SUBSTITUTE"
        ? "替补转正 · 已确认"
        : "已确认出战";
  const wclUrl = `https://cn.warcraftlogs.com/character/id/${encodeURIComponent(character.wclId)}`;

  return (
    <HoverCard openDelay={80} closeDelay={80}>
      <HoverCardTrigger asChild>
        <a
          href={wclUrl}
          target="_blank"
          rel="noreferrer"
          className="group flex w-28 flex-col items-center gap-3 rounded-lg px-2 py-1 text-center outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="relative mt-1 block size-[5.25rem]">
            <span
              className="absolute inset-0 rounded-full border-2 bg-background p-1 shadow-sm transition-transform group-hover:scale-105"
              style={{ borderColor: character.classColor ?? "var(--border)" }}
            >
              {spec ? (
                <GameIcon src={spec.iconUrl} alt={spec.name} className="size-full rounded-full object-cover" />
              ) : (
                <GameIcon
                  src={character.classIconUrl}
                  alt={character.className}
                  className="size-full rounded-full object-cover"
                />
              )}
            </span>
            {isOwn ? (
              <span
                className="absolute right-0 top-0 size-3.5 rounded-full border-2 border-background bg-sky-500 shadow-sm"
                title="这是你的角色"
              />
            ) : null}
            <span
              className="absolute -bottom-2 left-1/2 max-w-full -translate-x-1/2 truncate rounded-full border bg-background px-2 py-0.5 text-[10px] font-medium shadow-sm"
              style={{ borderColor: character.classColor ?? undefined, color: character.classColor ?? undefined }}
            >
              {spec?.name ?? "未指定专精"}
            </span>
          </span>
          <span className="flex min-w-0 flex-col items-center gap-1">
            <ClassAccent color={character.classColor}>
              <span className="max-w-28 truncate text-sm font-semibold">{character.name}</span>
            </ClassAccent>
            <Badge
              variant={signup.status === "BENCH" ? "secondary" : "outline"}
              className="max-w-full truncate text-[10px]"
            >
              {statusLabel}
            </Badge>
          </span>
        </a>
      </HoverCardTrigger>
      <HoverCardContent className="w-80">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <GameIcon src={character.classIconUrl} alt="" className="size-10 rounded-md" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">
                <ClassAccent color={character.classColor}>{character.name}</ClassAccent> · {character.realm}
              </p>
              <p className="truncate text-xs text-muted-foreground">{signup.memberName}</p>
            </div>
            <CharacterVerificationBadge character={character} />
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-md border p-2.5 text-xs">
            <Detail label="职业" value={character.className} />
            <Detail label="专精" value={spec?.name ?? character.activeSpecName} />
            <Detail label="职责" value={signup.preferredRole ? roleLabels[signup.preferredRole] : null} />
            <Detail label="种族" value={character.raceName} />
            <Detail label="装等" value={character.itemLevel ?? character.averageItemLevel} />
            <Detail label="状态" value={statusLabel} />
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
