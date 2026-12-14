import { createHash } from "node:crypto";

const toId = (value) => (value == null ? null : String(value));

/**
 * Produce a read-only projection of legacy activity snapshots onto the new
 * execution/note model. This function never mutates its input or the database.
 */
export function previewLegacySnapshotMigration({
  targets = [],
  snapshots = [],
  blocks = [],
  tasks = [],
  sourceTasks = [],
  slots = [],
  strategyItems = [],
  signups = [],
  gameSpells = [],
  expandApplied = false,
}) {
  const targetById = new Map(targets.map((row) => [toId(row.id), row]));
  const signupById = new Map(signups.map((row) => [toId(row.id), row]));
  const sourceTaskById = new Map(sourceTasks.map((row) => [toId(row.id), row]));
  const spellByLegacyId = new Map(gameSpells.map((row) => [toId(row.id), toId(row.spell_id)]));
  const itemsByLegacyTaskId = new Map();
  const itemsByLegacyBlockId = new Map();
  for (const item of strategyItems) {
    if (item.legacy_source_task_id != null) {
      itemsByLegacyTaskId.set(toId(item.legacy_source_task_id), item);
    }
    if (item.legacy_source_block_id != null) {
      itemsByLegacyBlockId.set(toId(item.legacy_source_block_id), item);
    }
  }

  const snapshotPlans = snapshots.map((snapshot) => {
    const snapshotId = toId(snapshot.id);
    const target = targetById.get(toId(snapshot.target_id));
    const planIssues = [];
    const addIssue = (code, sourceId = null) => {
      planIssues.push({ code, sourceId: toId(sourceId) });
    };
    if (!target) addIssue("TARGET_MISSING", snapshot.target_id);
    if (
      target?.strategy_version_id != null &&
      snapshot.source_version_id != null &&
      toId(target.strategy_version_id) !== toId(snapshot.source_version_id)
    ) {
      addIssue("SNAPSHOT_VERSION_DIFFERS_FROM_TARGET", snapshot.id);
    }
    if (target?.strategy_id == null && target?.strategy_version_id != null) {
      addIssue("DIRECT_STRATEGY_NOT_BACKFILLED", target.id);
    }

    const snapshotSlots = slots.filter((row) => toId(row.snapshot_id) === snapshotId);
    const slotByKey = new Map(snapshotSlots.map((row) => [row.slot_key, row]));
    const snapshotBlocks = blocks.filter((row) => toId(row.snapshot_id) === snapshotId).sort(byOrderThenId);
    const noteBlocks = snapshotBlocks.filter((row) => row.type === "NOTES");
    const positioningBlocks = snapshotBlocks.filter((row) => row.type === "POSITIONING");
    const otherBlocks = snapshotBlocks.filter((row) => !["NOTES", "POSITIONING"].includes(row.type));

    const noteMarkdown = noteBlocks
      .map((row) => row.markdown ?? "")
      .filter(Boolean)
      .join("\n\n");
    const notes = {
      sourceBlockIds: noteBlocks.map((row) => toId(row.id)),
      nonEmptyBlockCount: noteBlocks.filter((row) => Boolean(row.markdown)).length,
      markdownCharacters: noteMarkdown.length,
      markdownSha256: sha256(noteMarkdown),
      target: noteBlocks.length ? "ACTIVITY_BOSS_NOTE" : null,
      requiresMarkdownToTiptapReview: noteMarkdown.length > 0,
    };
    if (noteMarkdown) addIssue("LEGACY_MARKDOWN_NOTE_CONVERSION_REVIEW_REQUIRED", snapshot.target_id);

    const positioning = positioningBlocks.map((block) => {
      const item = block.source_block_id == null ? null : itemsByLegacyBlockId.get(toId(block.source_block_id));
      const belongsToTargetStrategy =
        item != null && target?.strategy_id != null && toId(item.strategy_id) === toId(target.strategy_id);
      if (
        item?.legacy_source_version_id != null &&
        snapshot.source_version_id != null &&
        toId(item.legacy_source_version_id) !== toId(snapshot.source_version_id)
      ) {
        addIssue("POSITIONING_SOURCE_VERSION_DIFFERS_FROM_SNAPSHOT", block.id);
      }
      const matchesCurrentDefinition =
        belongsToTargetStrategy &&
        item.kind === "POSITIONING" &&
        item.label === block.title &&
        item.order_index === block.order_index &&
        item.description === (block.markdown ?? null) &&
        item.schema_version === block.schema_version &&
        jsonEqual(item.config, block.config);
      if (!belongsToTargetStrategy) addIssue("POSITIONING_SOURCE_ITEM_UNMAPPED", block.id);
      else if (!matchesCurrentDefinition) addIssue("POSITIONING_SNAPSHOT_DIFFERS_FROM_DEFINITION", block.id);
      return {
        snapshotBlockId: toId(block.id),
        sourceBlockId: toId(block.source_block_id),
        strategyItemId: item && belongsToTargetStrategy ? toId(item.id) : null,
        matchesCurrentDefinition,
      };
    });
    if (otherBlocks.length) {
      for (const block of otherBlocks) addIssue("UNSUPPORTED_SNAPSHOT_BLOCK_TYPE", block.id);
    }

    if (snapshotSlots.length) {
      addIssue("LEGACY_TACTICAL_SLOTS_REQUIRE_ARCHIVE", snapshot.id);
    }

    const taskGroups = new Map();
    for (const task of tasks.filter((row) => toId(row.snapshot_id) === snapshotId).sort(byOrderThenId)) {
      const groupKey = task.source_task_id == null ? `snapshot-only:${task.id}` : `source:${task.source_task_id}`;
      const group = taskGroups.get(groupKey) ?? [];
      group.push(task);
      taskGroups.set(groupKey, group);
    }

    const executionPlans = [...taskGroups.values()].map((sourceRows) => {
      const first = sourceRows[0];
      const sourceTaskId = toId(first.source_task_id);
      const item = sourceTaskId == null ? null : itemsByLegacyTaskId.get(sourceTaskId);
      const sourceTask = sourceTaskId == null ? null : sourceTaskById.get(sourceTaskId);
      const issues = [];
      const addTaskIssue = (code, sourceId = null) => issues.push({ code, sourceId: toId(sourceId) });
      if (sourceTaskId == null) addTaskIssue("ACTIVITY_ONLY_TASK_HAS_NO_SOURCE", first.id);
      if (!item) addTaskIssue("SOURCE_TASK_NOT_IN_BASELINE_DEFINITION", sourceTaskId ?? first.id);
      if (item && (target?.strategy_id == null || toId(item.strategy_id) !== toId(target.strategy_id))) {
        addTaskIssue("SOURCE_TASK_ITEM_BELONGS_TO_DIFFERENT_STRATEGY", sourceTaskId);
      }
      if (
        item?.legacy_source_version_id != null &&
        snapshot.source_version_id != null &&
        toId(item.legacy_source_version_id) !== toId(snapshot.source_version_id)
      ) {
        addTaskIssue("SOURCE_TASK_VERSION_DIFFERS_FROM_SNAPSHOT_VERSION", sourceTaskId);
      }
      if (item && item.kind !== first.kind) addTaskIssue("SOURCE_TASK_KIND_MISMATCH", sourceTaskId);
      if (item && item.label !== first.label) addTaskIssue("SNAPSHOT_TASK_LABEL_DIFFERS_FROM_DEFINITION", sourceTaskId);
      if (item && item.task_type_id != null && item.task_type_id !== first.task_type_id) {
        addTaskIssue("SNAPSHOT_TASK_TYPE_DIFFERS_FROM_DEFINITION", sourceTaskId);
      }
      if (item && sourceTask && normalizeNote(item.description) !== normalizeNote(sourceTask.notes)) {
        addTaskIssue("MIGRATED_DEFINITION_NOTES_DIFFER_FROM_SOURCE", sourceTaskId);
      }
      if (sourceRows.some((row) => row.kind !== first.kind))
        addTaskIssue("SNAPSHOT_TASK_GROUP_KIND_MISMATCH", sourceTaskId);

      const entries = [];
      const definitionNote = normalizeNote(sourceTask?.notes);
      const taskNoteProjection = sourceRows.map((row) => {
        const value = normalizeNote(row.notes);
        return {
          sourceSnapshotTaskId: toId(row.id),
          matchesSourceDefinition: value === definitionNote,
          note: summarizeNote(value),
        };
      });
      if (sourceTask && taskNoteProjection.some((row) => !row.matchesSourceDefinition)) {
        addTaskIssue("ACTIVITY_TASK_NOTES_DIFFER_FROM_DEFINITION_REVIEW_REQUIRED", sourceTaskId);
      }
      sourceRows.forEach((row, rowIndex) => {
        if (row.encounter_spell_id != null) {
          addTaskIssue("LEGACY_ENCOUNTER_SPELL_REQUIRES_MECHANIC_REVIEW", row.id);
        }
        const snapshotPlayerSpell = spellByLegacyId.get(toId(row.player_spell_id)) ?? null;
        if (
          (row.player_spell_id != null && snapshotPlayerSpell == null) ||
          snapshotPlayerSpell !== toId(item?.player_spell_id)
        ) {
          addTaskIssue("LEGACY_PLAYER_SPELL_DIFFERS_FROM_DEFINITION", row.id);
        }
        const roleRefs = {};
        for (const role of ["executor", "fallback", "target"]) {
          const signupField = `${role}_signup_id`;
          const slotField = `${role}_slot_key`;
          const directId = toId(row[signupField]);
          const slotKey = row[slotField];
          const slot = slotKey == null ? null : slotByKey.get(slotKey);
          if (slotKey != null && !slot) addTaskIssue("TASK_SLOT_REFERENCE_MISSING", row.id);
          const slotSignupId = toId(slot?.signup_id);
          if (directId && slotSignupId && directId !== slotSignupId) {
            addTaskIssue("TASK_DIRECT_AND_SLOT_SIGNUP_CONFLICT", row.id);
          }
          roleRefs[role] = directId ?? slotSignupId;
        }

        if (roleRefs.fallback != null) addTaskIssue("LEGACY_FALLBACK_ROLE_NOT_REPRESENTABLE", row.id);
        if (roleRefs.target != null) addTaskIssue("LEGACY_TARGET_ROLE_NOT_REPRESENTABLE", row.id);
        if (row.people_snapshot != null && Object.values(row.people_snapshot).some(Boolean)) {
          addTaskIssue("FROZEN_PERSON_REQUIRES_ARCHIVE", row.id);
        }
        if (row.repeat_rule != null) addTaskIssue("LEGACY_REPEAT_RULE_NOT_REPRESENTABLE", row.id);

        if (first.kind !== "TIMELINE" && hasTimingFields(row)) {
          addTaskIssue("NON_TIMELINE_TASK_HAS_UNMAPPABLE_TIMING", row.id);
        }
        if (first.kind === "TIMELINE" && row.offset_ms == null && roleRefs.executor != null) {
          addTaskIssue("TIMELINE_ENTRY_HAS_NO_OFFSET", row.id);
        }
        if (first.kind === "TIMELINE" && roleRefs.executor == null && hasTimingFields(row)) {
          addTaskIssue("UNASSIGNED_TIMELINE_DATA_REQUIRES_ARCHIVE", row.id);
        }

        if (roleRefs.executor == null) return;
        const signup = signupById.get(roleRefs.executor);
        if (!signup) {
          addTaskIssue("ASSIGNED_SIGNUP_NOT_FOUND", row.id);
          return;
        }
        if (toId(signup.activity_id) !== toId(target?.activity_id)) {
          addTaskIssue("ASSIGNED_SIGNUP_BELONGS_TO_DIFFERENT_ACTIVITY", row.id);
          return;
        }
        if (Number(signup.status) !== 1 || signup.character_id == null) {
          addTaskIssue("ASSIGNED_SIGNUP_NOT_CURRENTLY_CONFIRMED_WITH_CHARACTER", row.id);
          return;
        }
        entries.push({
          sourceSnapshotTaskId: toId(row.id),
          signupId: roleRefs.executor,
          orderIndex: rowIndex,
          offsetMs: first.kind === "TIMELINE" ? row.offset_ms : 0,
          windowMs: first.kind === "TIMELINE" ? row.window_ms : null,
          phaseLabel: first.kind === "TIMELINE" ? row.phase_label : null,
          occurrence:
            first.kind === "TIMELINE" ? (row.occurrence ?? rowIndex) : first.kind === "SEQUENCE" ? rowIndex : 0,
          reminderMs: first.kind === "TIMELINE" ? row.reminder_ms : null,
        });
      });

      const entryKeys = entries.map((entry) => `${entry.signupId}:${entry.occurrence}`);
      if (new Set(entryKeys).size !== entryKeys.length) {
        addTaskIssue("PROPOSED_ENTRIES_VIOLATE_UNIQUE_MEMBER_OCCURRENCE", sourceTaskId ?? first.id);
      }

      const codes = [...new Set(issues.map((issue) => issue.code))];
      for (const code of codes) addIssue(code, sourceTaskId ?? first.id);
      return {
        strategyItemId: item && toId(item.strategy_id) === toId(target?.strategy_id) ? toId(item.id) : null,
        legacySourceTaskId: sourceTaskId,
        kind: first.kind,
        sourceSnapshotTaskIds: sourceRows.map((row) => toId(row.id)),
        proposedEntries: entries,
        taskNoteProjection: {
          baseline: summarizeNote(definitionNote),
          snapshotRows: taskNoteProjection,
        },
        issueCodes: codes,
        state: codes.length ? "REVIEW_REQUIRED" : "READY_FOR_MANUAL_REVIEW",
      };
    });

    const issueCodes = [...new Set(planIssues.map((issue) => issue.code))];
    return {
      snapshotId,
      targetId: toId(snapshot.target_id),
      activityId: target ? toId(target.activity_id) : null,
      bossId: target ? toId(target.boss_id) : null,
      sourceVersionId: toId(snapshot.source_version_id),
      status: snapshot.status,
      assignmentMode: snapshot.assignment_mode,
      noteProjection: notes,
      positioningProjection: positioning,
      tacticalSlotCount: snapshotSlots.length,
      executionPlans,
      issueCodes,
      requiresLegacyRetention: true,
      legacyRetentionReason: "RETAIN_UNTIL_COMPATIBILITY_AND_POST_MIGRATION_RECONCILIATION_COMPLETE",
    };
  });

  const issues = snapshotPlans.flatMap((plan) =>
    plan.issueCodes.map((code) => ({ snapshotId: plan.snapshotId, targetId: plan.targetId, code })),
  );
  return {
    mode: "READ_ONLY_PROJECTION",
    writesDatabase: false,
    state: !expandApplied ? "WAITING_FOR_EXPAND" : issues.length ? "REVIEW_REQUIRED" : "READY_FOR_MANUAL_REVIEW",
    expandApplied,
    snapshotCount: snapshots.length,
    mappedSnapshotCount: snapshotPlans.filter((plan) => plan.issueCodes.length === 0).length,
    snapshotsRequiringReview: snapshotPlans.filter((plan) => plan.issueCodes.length > 0).length,
    snapshotsRequiringLegacyRetention: snapshotPlans.filter((plan) => plan.requiresLegacyRetention).length,
    sourceTaskRows: tasks.length,
    executionPlanCount: snapshotPlans.reduce((sum, plan) => sum + plan.executionPlans.length, 0),
    candidateEntryCount: snapshotPlans.reduce(
      (sum, plan) =>
        sum + plan.executionPlans.reduce((entrySum, execution) => entrySum + execution.proposedEntries.length, 0),
      0,
    ),
    issueCount: issues.length,
    issues,
    snapshots: snapshotPlans,
    safeToDropLegacySnapshotTables: false,
  };
}

function byOrderThenId(left, right) {
  const orderDifference = Number(left.order_index ?? 0) - Number(right.order_index ?? 0);
  if (orderDifference) return orderDifference;
  const leftId = BigInt(left.id);
  const rightId = BigInt(right.id);
  return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
}

function hasTimingFields(row) {
  return (
    (row.offset_ms != null && Number(row.offset_ms) !== 0) ||
    row.window_ms != null ||
    row.phase_label != null ||
    (row.occurrence != null && Number(row.occurrence) !== 0) ||
    row.reminder_ms != null
  );
}

function jsonEqual(left, right) {
  return canonicalJson(left) === canonicalJson(right);
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function normalizeNote(value) {
  if (value == null || value === "") return null;
  return String(value);
}

function summarizeNote(value) {
  return {
    present: value != null,
    characters: value?.length ?? 0,
    sha256: value == null ? null : sha256(value),
  };
}
