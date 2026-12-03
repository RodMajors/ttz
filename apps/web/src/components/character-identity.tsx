"use client";

import type { CharacterSummary } from "@ttz/contracts";
import { SquareArrowUpRightExit } from "lucide-react";
import { ClassAccent } from "@/components/class-accent";
import { GameIcon } from "@/components/game-icon";
import { Badge } from "@/components/ui/badge";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";

/** Character link with a compact hover card for roster context. */
export function CharacterIdentity({ character, className }: { character: CharacterSummary; className?: string }) {
  const wclUrl = `https://cn.warcraftlogs.com/character/id/${encodeURIComponent(character.wclId)}`;
  return (
    <HoverCard openDelay={60} closeDelay={80}>
      <HoverCardTrigger asChild>
        <a
          href={wclUrl}
          target="_blank"
          rel="noreferrer"
          className={`inline-flex min-w-0 items-center gap-2 rounded-md hover:underline ${className ?? ""}`}
          onClick={(event) => event.stopPropagation()}
        >
          <GameIcon src={character.classIconUrl} alt="" className="size-6 rounded" />
          <ClassAccent color={character.classColor}>
            <span className="truncate">{character.name}</span>
          </ClassAccent>
          <span className="truncate text-xs text-muted-foreground">{character.realm}</span>
        </a>
      </HoverCardTrigger>
      <HoverCardContent className="w-80" onClick={(event) => event.stopPropagation()}>
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <GameIcon src={character.classIconUrl} alt="" className="size-12 rounded-md" />
            <div className="min-w-0">
              <p className="truncate font-semibold text-lg">
                <ClassAccent color={character.classColor}>{character.name}</ClassAccent>
              </p>
              <p className="truncate text-xs text-muted-foreground">{character.realm}</p>
            </div>
            {character.isRetired ? <Badge variant="destructive">已退役</Badge> : null}
            <CharacterVerificationBadge character={character} className="ml-auto" />
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-md border p-2.5 text-xs">
            <Detail label="职业" value={character.className} />
            <Detail label="专精" value={character.activeSpecName} />
            <Detail label="种族" value={character.raceName} />
            <Detail label="装等" value={character.itemLevel ?? character.averageItemLevel} />
            <Detail label="阵营" value={character.faction === 0 ? "部落" : character.faction === 1 ? "联盟" : null} />
            <Detail label="公会" value={character.guildName} />
          </div>
          {character.availableSpecs.length ? (
            <div className="flex flex-wrap gap-1.5 justify-center">
              {character.availableSpecs.map((spec) => (
                <span key={spec.id} className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-1 text-xs">
                  <GameIcon src={spec.iconUrl} alt="" className="size-4 rounded-sm" />
                  {spec.name}
                </span>
              ))}
            </div>
          ) : null}
          <div className="text-right">
            <a
              href={wclUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
            >
              在 Warcraft Logs 中打开
              <SquareArrowUpRightExit className="size-3 shrink-0" />
            </a>
          </div>
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}

/** Verification state badge shared by character table cells and hover cards. */
export function CharacterVerificationBadge({
  character,
  className,
}: {
  character: Pick<CharacterSummary, "verificationStatus">;
  className?: string;
}) {
  const status = character.verificationStatus;
  const label =
    status === "VERIFIED" ? "已验证" : status === "REJECTED" ? "未通过" : status === "PENDING" ? "待审核" : "未验证";
  const color =
    status === "VERIFIED"
      ? "border-emerald-600/30 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300"
      : status === "REJECTED"
        ? "border-destructive/30 bg-destructive/10 text-destructive"
        : "border-amber-600/30 bg-amber-600/10 text-amber-700 dark:text-amber-300";
  return (
    <Badge variant="outline" className={`${color} ${className ?? ""}`}>
      {label}
    </Badge>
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
