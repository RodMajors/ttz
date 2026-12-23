import { z } from "zod";

const id = z.string().regex(/^[1-9][0-9]{0,19}$/);

export const raidPlanSourceInputSchema = z.strictObject({
  sourcePath: z
    .string()
    .trim()
    .min(3)
    .max(128)
    .regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)+$/i, "RaidPlan path 格式不正确"),
  enabled: z.boolean().default(true),
});
export type RaidPlanSourceInput = z.infer<typeof raidPlanSourceInputSchema>;

export const positioningMapSourceSchema = z.object({
  raidId: id,
  raidName: z.string(),
  provider: z.literal("RAIDPLAN"),
  sourcePath: z.string(),
  enabled: z.boolean(),
  latestRunId: id.nullable(),
  latestRunStatus: z.string().nullable(),
});
export const positioningMapSourcesSchema = z.array(positioningMapSourceSchema);
export type PositioningMapSourceView = z.infer<typeof positioningMapSourceSchema>;

export const positioningMapAssetSchema = z.object({
  id,
  bossId: id.nullable(),
  bossName: z.string().nullable(),
  sourceBossKey: z.string(),
  sourceMapSlug: z.string(),
  name: z.string(),
  sourceUrl: z.string().url(),
  yards: z.number().nullable(),
  worldMapId: z.number().int().nullable(),
  worldX: z.number().nullable(),
  worldY: z.number().nullable(),
  worldYaw: z.number().nullable(),
  worldHeight: z.number().nullable(),
  hidden: z.boolean(),
  status: z.enum(["PENDING", "MATCHED", "UNMATCHED", "RETIRED"]),
  versionId: id.nullable(),
  versionUrl: z.string().url().nullable(),
});
export const positioningMapAssetListSchema = z.array(positioningMapAssetSchema);
export type PositioningMapAssetView = z.infer<typeof positioningMapAssetSchema>;

export const positioningMapSyncRunSchema = z.object({
  id,
  raidId: id,
  raidName: z.string(),
  mode: z.enum(["PREVIEW", "APPLY"]),
  status: z.enum(["QUEUED", "RUNNING", "SUCCEEDED", "FAILED"]),
  jobId: z.string().nullable(),
  summary: z.record(z.string(), z.unknown()).nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
  startedAt: z.string().datetime({ offset: true }).nullable(),
  completedAt: z.string().datetime({ offset: true }).nullable(),
});
export type PositioningMapSyncRunView = z.infer<typeof positioningMapSyncRunSchema>;

export const positioningMapSyncPreviewSchema = z.object({
  run: positioningMapSyncRunSchema,
  assets: positioningMapAssetListSchema,
});

export const positioningMapSyncEnqueueSchema = z.object({ jobId: z.string(), runId: id });
export const positioningMapSyncStatusSchema = z.object({
  jobId: z.string(),
  state: z.string(),
  progress: z.unknown().nullable(),
  result: z.unknown().nullable(),
  failedReason: z.string().nullable(),
});

export const positioningMapApplyInputSchema = z.strictObject({
  assetIds: z.array(id).min(1).max(200),
});
export type PositioningMapApplyInput = z.infer<typeof positioningMapApplyInputSchema>;

export const positioningMapRunDetailSchema = positioningMapSyncPreviewSchema;
