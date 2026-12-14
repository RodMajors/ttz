import assert from "node:assert/strict";
import test from "node:test";
import { previewLegacySnapshotMigration } from "./tactics-migration-preview.mjs";

test("projects a single confirmed assignment without writing or dropping legacy snapshots", () => {
  const preview = previewLegacySnapshotMigration({
    targets: [{ id: 1n, activity_id: 2n, boss_id: 3n, strategy_id: 9n }],
    snapshots: [{ id: 10n, target_id: 1n, source_version_id: 8n, status: "EDITING", assignment_mode: "DIRECT" }],
    tasks: [
      {
        id: 100n,
        snapshot_id: 10n,
        source_task_id: 20n,
        kind: "ASSIGNMENT",
        order_index: 0,
        executor_signup_id: 30n,
        fallback_signup_id: null,
        target_signup_id: null,
        executor_slot_key: null,
        fallback_slot_key: null,
        target_slot_key: null,
        offset_ms: null,
        window_ms: null,
        phase_label: null,
        occurrence: null,
        reminder_ms: null,
        repeat_rule: null,
        people_snapshot: null,
        notes: null,
      },
    ],
    strategyItems: [{ id: 40n, strategy_id: 9n, legacy_source_task_id: 20n, kind: "ASSIGNMENT" }],
    signups: [{ id: 30n, activity_id: 2n, status: 1, character_id: 300n }],
    expandApplied: true,
  });

  assert.equal(preview.mode, "READ_ONLY_PROJECTION");
  assert.equal(preview.writesDatabase, false);
  assert.equal(preview.state, "READY_FOR_MANUAL_REVIEW");
  assert.equal(preview.safeToDropLegacySnapshotTables, false);
  assert.equal(
    preview.snapshots[0].legacyRetentionReason,
    "RETAIN_UNTIL_COMPATIBILITY_AND_POST_MIGRATION_RECONCILIATION_COMPLETE",
  );
  assert.equal(preview.issueCount, 0);
  assert.equal(preview.executionPlanCount, 1);
  assert.equal(preview.candidateEntryCount, 1);
  assert.deepEqual(preview.snapshots[0].executionPlans[0].proposedEntries, [
    {
      sourceSnapshotTaskId: "100",
      signupId: "30",
      orderIndex: 0,
      offsetMs: 0,
      windowMs: null,
      phaseLabel: null,
      occurrence: 0,
      reminderMs: null,
    },
  ]);
});

test("flags legacy roles, inactive signups, markdown and snapshot slot state for review", () => {
  const preview = previewLegacySnapshotMigration({
    targets: [{ id: 1n, activity_id: 2n, boss_id: 3n, strategy_id: 9n }],
    snapshots: [{ id: 10n, target_id: 1n, source_version_id: 8n, status: "LOCKED", assignment_mode: "LEGACY" }],
    blocks: [
      {
        id: 50n,
        snapshot_id: 10n,
        source_block_id: null,
        type: "NOTES",
        title: "笔记",
        order_index: 1,
        markdown: "**保留原文**",
      },
    ],
    tasks: [
      {
        id: 100n,
        snapshot_id: 10n,
        source_task_id: 20n,
        kind: "TIMELINE",
        order_index: 0,
        executor_signup_id: 30n,
        fallback_signup_id: 31n,
        target_signup_id: null,
        executor_slot_key: null,
        fallback_slot_key: null,
        target_slot_key: null,
        offset_ms: 1000,
        window_ms: 500,
        phase_label: "P1",
        occurrence: 1,
        reminder_ms: 250,
        repeat_rule: null,
        people_snapshot: { executor: { characterName: "历史角色" } },
        notes: "任务备注",
      },
    ],
    sourceTasks: [{ id: 20n, version_id: 8n, notes: "默认任务说明" }],
    slots: [{ id: 70n, snapshot_id: 10n, slot_key: "executor", signup_id: 30n, user_id_snapshot: 7n }],
    strategyItems: [{ id: 40n, strategy_id: 9n, legacy_source_task_id: 20n, kind: "TIMELINE" }],
    signups: [
      { id: 30n, activity_id: 2n, status: 2, character_id: 300n },
      { id: 31n, activity_id: 2n, status: 1, character_id: 301n },
    ],
    expandApplied: true,
  });

  const plan = preview.snapshots[0];
  assert.equal(preview.writesDatabase, false);
  assert.equal(preview.safeToDropLegacySnapshotTables, false);
  assert.equal(plan.requiresLegacyRetention, true);
  assert.equal(plan.noteProjection.requiresMarkdownToTiptapReview, true);
  assert.ok(plan.issueCodes.includes("LEGACY_MARKDOWN_NOTE_CONVERSION_REVIEW_REQUIRED"));
  assert.ok(plan.issueCodes.includes("LEGACY_TACTICAL_SLOTS_REQUIRE_ARCHIVE"));
  assert.ok(plan.executionPlans[0].issueCodes.includes("LEGACY_FALLBACK_ROLE_NOT_REPRESENTABLE"));
  assert.ok(plan.executionPlans[0].issueCodes.includes("ASSIGNED_SIGNUP_NOT_CURRENTLY_CONFIRMED_WITH_CHARACTER"));
  assert.ok(plan.executionPlans[0].issueCodes.includes("ACTIVITY_TASK_NOTES_DIFFER_FROM_DEFINITION_REVIEW_REQUIRED"));
  assert.doesNotMatch(JSON.stringify(plan), /默认任务说明|任务备注/);
});

test("resolves legacy slot-bound executors and preserves timeline fields in the projection", () => {
  const preview = previewLegacySnapshotMigration({
    targets: [{ id: 1n, activity_id: 2n, boss_id: 3n, strategy_id: 9n }],
    snapshots: [{ id: 10n, target_id: 1n, source_version_id: 8n, status: "EDITING", assignment_mode: "LEGACY" }],
    tasks: [
      {
        id: 100n,
        snapshot_id: 10n,
        source_task_id: 20n,
        kind: "TIMELINE",
        order_index: 4,
        executor_signup_id: null,
        fallback_signup_id: null,
        target_signup_id: null,
        executor_slot_key: "interrupt-1",
        fallback_slot_key: null,
        target_slot_key: null,
        offset_ms: 5000,
        window_ms: 1000,
        phase_label: "P2",
        occurrence: 3,
        reminder_ms: 500,
        repeat_rule: null,
        people_snapshot: null,
        notes: null,
      },
    ],
    slots: [{ id: 70n, snapshot_id: 10n, slot_key: "interrupt-1", signup_id: 30n }],
    strategyItems: [{ id: 40n, strategy_id: 9n, legacy_source_task_id: 20n, kind: "TIMELINE" }],
    signups: [{ id: 30n, activity_id: 2n, status: 1, character_id: 300n }],
    expandApplied: true,
  });

  assert.deepEqual(preview.snapshots[0].executionPlans[0].proposedEntries[0], {
    sourceSnapshotTaskId: "100",
    signupId: "30",
    orderIndex: 0,
    offsetMs: 5000,
    windowMs: 1000,
    phaseLabel: "P2",
    occurrence: 3,
    reminderMs: 500,
  });
  assert.equal(preview.snapshots[0].executionPlans[0].issueCodes.length, 0);
});

test("does not report a failed conversion before the additive schema exists", () => {
  const preview = previewLegacySnapshotMigration({
    targets: [{ id: 1n, activity_id: 2n, boss_id: 3n, strategy_version_id: 8n }],
    snapshots: [{ id: 10n, target_id: 1n, source_version_id: 8n, status: "EDITING" }],
  });
  assert.equal(preview.state, "WAITING_FOR_EXPAND");
  assert.equal(preview.expandApplied, false);
  assert.equal(preview.safeToDropLegacySnapshotTables, false);
});

test("matches historical positioning only after comparing schema version, config, title and order", () => {
  const config = { points: [{ x: 1, y: 2 }] };
  const source = {
    targets: [{ id: 1n, activity_id: 2n, boss_id: 3n, strategy_id: 9n }],
    snapshots: [{ id: 10n, target_id: 1n, source_version_id: 8n }],
    blocks: [
      {
        id: 51n,
        snapshot_id: 10n,
        source_block_id: 50n,
        type: "POSITIONING",
        schema_version: 1,
        title: "P1",
        order_index: 0,
        markdown: null,
        config,
      },
    ],
    strategyItems: [
      {
        id: 40n,
        strategy_id: 9n,
        legacy_source_version_id: 8n,
        legacy_source_block_id: 50n,
        kind: "POSITIONING",
        schema_version: 1,
        label: "P1",
        order_index: 0,
        description: null,
        config,
      },
    ],
    expandApplied: true,
  };
  assert.equal(
    previewLegacySnapshotMigration(source).snapshots[0].positioningProjection[0].matchesCurrentDefinition,
    true,
  );
  source.strategyItems[0].config = { points: [] };
  assert.ok(
    previewLegacySnapshotMigration(source).snapshots[0].issueCodes.includes(
      "POSITIONING_SNAPSHOT_DIFFERS_FROM_DEFINITION",
    ),
  );
});
