"use client";

import { useQuery } from "@tanstack/react-query";
import { type PublicHighlight, type RaidProgressPlan, raidEpicTimelineSchema } from "@ttz/contracts";
import type { MotionValue } from "motion/react";
import { apiRequest } from "@/lib/api-client";
import { Chronicles } from "./chronicles";
import { RaidChart } from "./raid-chart";
import { lastRaid } from "./raid-snapshot";
import { StarRoster } from "./star-roster";

type Boss = RaidProgressPlan["bosses"][number];
export type Encounter = Pick<
  Boss,
  | "id"
  | "name"
  | "icon"
  | "firstKillAt"
  | "attemptCount"
  | "status"
  | "bestPercent"
  | "bestPhaseNumber"
  | "bestPhaseIsIntermission"
> & { pullPhases: Pick<Boss["pullPhases"][number], "phaseNumber" | "isIntermission">[] };
export type Raid = Pick<RaidProgressPlan, "raidName" | "season" | "lastSyncedAt" | "raidBackground"> & {
  bosses: Encounter[];
};

interface CampaignProps {
  chapter: number;
  position: MotionValue<number>;
  jump: (step: number, immediate?: boolean) => void;
  slide: number;
  photos: PublicHighlight[];
}

export function Campaign({ chapter, position, jump, slide, photos }: CampaignProps) {
  const query = useQuery({
    queryKey: ["raid-progress", "epic-timeline"],
    queryFn: ({ signal }) => apiRequest("/raid-progress/epic-timeline", raidEpicTimelineSchema, { signal }),
    enabled: chapter === 2 || chapter === 4,
    refetchInterval: 60_000,
    retry: false,
  });
  const live = query.data?.bosses.length ? query.data : null;
  const raid = live ?? lastRaid;
  return (
    <>
      <RaidChart
        key={raid.raidName}
        raid={raid}
        active={chapter === 2}
        position={position}
        archived={!live || query.isError}
        loading={query.isPending}
      />
      <StarRoster position={position} active={chapter === 3} />
      {photos.length > 0 && (
        <Chronicles photos={photos} raid={live} position={position} active={chapter === 4} slide={slide} jump={jump} />
      )}
    </>
  );
}
