import { activityListQuerySchema, createActivitySchema, rosterUpdateSchema, signupSchema } from "@ttz/contracts";
import { describe, expect, it } from "vitest";

describe("activity request rules", () => {
  it("accepts a single-day date range and rejects reversed/invalid dates", () => {
    expect(activityListQuerySchema.safeParse({ startDate: "2026-11-24", endDate: "2026-11-24" }).success).toBe(true);
    expect(activityListQuerySchema.safeParse({ startDate: "2026-11-25", endDate: "2026-11-24" }).success).toBe(false);
    expect(activityListQuerySchema.safeParse({ startDate: "2026-02-30" }).success).toBe(false);
  });

  it("requires a character and spec for normal signup or substitute intent", () => {
    expect(signupSchema.safeParse({ intent: "SIGNUP" }).success).toBe(false);
    expect(signupSchema.safeParse({ intent: "SUBSTITUTE" }).success).toBe(false);
    expect(signupSchema.safeParse({ intent: "SIGNUP", characterId: "1", preferredSpecId: 3 }).success).toBe(true);
    expect(signupSchema.safeParse({ intent: "SUBSTITUTE", characterId: "1", preferredSpecId: 3 }).success).toBe(true);
  });

  it("requires a reason for leave intent and does not require a character", () => {
    expect(signupSchema.safeParse({ intent: "LEAVE" }).success).toBe(false);
    expect(signupSchema.safeParse({ intent: "LEAVE", leaveReason: "临时有事" }).success).toBe(true);
  });

  it("rejects a duplicate signup in the final roster", () => {
    const entry = {
      signupId: "9",
      status: "CONFIRMED",
      characterId: "2",
      orderIndex: 0,
    } as const;
    const result = rosterUpdateSchema.safeParse({ version: 1, entries: [entry, entry] });
    expect(result.success).toBe(false);
  });

  it("rejects duplicate Boss targets in a raid activity", () => {
    const result = createActivitySchema.safeParse({
      name: "史诗团本开荒",
      type: "raid_progress",
      beginAt: "2026-12-01T12:00:00.000Z",
      signupDeadline: "2026-12-01T10:00:00.000Z",
      durationMinutes: 180,
      maxPlayers: 20,
      raid: {
        raidId: "3",
        progressPlanId: "1",
        targets: [
          { bossId: "2", orderIndex: 0, strategyVersionId: null },
          { bossId: "2", orderIndex: 1, strategyVersionId: null },
        ],
      },
    });

    expect(result.success).toBe(false);
  });

  it("accepts a manually selected raid without a progress plan", () => {
    const result = createActivitySchema.safeParse({
      name: "团本 Farm",
      type: "raid_farm",
      beginAt: "2026-12-01T12:00:00.000Z",
      signupDeadline: "2026-12-01T10:00:00.000Z",
      durationMinutes: 180,
      raid: { raidId: "3", targets: [{ bossId: "2", orderIndex: 0, strategyVersionId: null }] },
    });
    expect(result.success).toBe(true);
  });

  it("requires signup to close before the team-up time", () => {
    const result = createActivitySchema.safeParse({
      name: "团本开荒",
      type: "raid_progress",
      beginAt: "2026-12-01T12:00:00.000Z",
      teamUpAt: "2026-12-01T11:00:00.000Z",
      signupDeadline: "2026-12-01T11:30:00.000Z",
      durationMinutes: 180,
      raid: {
        raidId: "3",
        targets: [{ bossId: "2", orderIndex: 0, strategyVersionId: null }],
      },
    });

    expect(result.success).toBe(false);
  });

  it("requires team-up to be strictly earlier than the activity start", () => {
    const result = createActivitySchema.safeParse({
      name: "团本开荒",
      type: "raid_progress",
      beginAt: "2026-12-01T12:00:00.000Z",
      teamUpAt: "2026-12-01T12:00:00.000Z",
      signupDeadline: "2026-12-01T10:00:00.000Z",
      durationMinutes: 120,
      raid: { raidId: "3", targets: [{ bossId: "2", orderIndex: 0, strategyVersionId: null }] },
    });

    expect(result.success).toBe(false);
  });

  it("requires signup deadline to be strictly earlier than the team-up time", () => {
    const result = createActivitySchema.safeParse({
      name: "团本开荒",
      type: "raid_progress",
      beginAt: "2026-12-01T12:00:00.000Z",
      teamUpAt: "2026-12-01T11:00:00.000Z",
      signupDeadline: "2026-12-01T11:00:00.000Z",
      durationMinutes: 120,
      raid: { raidId: "3", targets: [{ bossId: "2", orderIndex: 0, strategyVersionId: null }] },
    });

    expect(result.success).toBe(false);
  });

  it("allows an activity to omit roster guidance and does not cap displayed role guidance", () => {
    const result = createActivitySchema.safeParse({
      name: "团本开荒",
      type: "raid_progress",
      beginAt: "2026-12-01T12:00:00.000Z",
      signupDeadline: "2026-12-01T10:00:00.000Z",
      durationMinutes: 180,
      maxPlayers: 10,
      tankSlots: 5,
      healerSlots: 5,
      meleeSlots: 5,
      rangedSlots: 5,
      raid: {
        raidId: "3",
        progressPlanId: "1",
        targets: [{ bossId: "2", orderIndex: 0, strategyVersionId: null }],
      },
    });
    const noGuidance = createActivitySchema.safeParse({
      name: "团本开荒",
      type: "raid_progress",
      beginAt: "2026-12-01T12:00:00.000Z",
      signupDeadline: "2026-12-01T10:00:00.000Z",
      durationMinutes: 180,
      maxPlayers: null,
      tankSlots: null,
      healerSlots: null,
      meleeSlots: null,
      rangedSlots: null,
      raid: {
        raidId: "3",
        progressPlanId: "1",
        targets: [{ bossId: "2", orderIndex: 0, strategyVersionId: null }],
      },
    });

    expect(result.success).toBe(true);
    expect(noGuidance.success).toBe(true);
  });
});
