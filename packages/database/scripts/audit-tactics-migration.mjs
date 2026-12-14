import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "../generated/client/index.js";
import { previewLegacySnapshotMigration } from "./tactics-migration-preview.mjs";

export async function buildAudit(prisma, { includeSource = false } = {}) {
  const requestedColumns = {
    boss_strategies: ["id", "boss_id", "name", "status"],
    boss_strategy_versions: ["id", "strategy_id", "version_no", "status", "content_mode", "created_at", "published_at"],
    boss_strategy_blocks: ["id", "version_id", "type", "title", "order_index", "schema_version", "config", "markdown"],
    boss_strategy_tasks: [
      "id",
      "version_id",
      "task_type_id",
      "kind",
      "order_index",
      "label",
      "encounter_spell_id",
      "player_spell_id",
      "executor_slot_key",
      "target_slot_key",
      "fallback_slot_key",
      "offset_ms",
      "window_ms",
      "notes",
    ],
    boss_strategy_slots: ["id", "version_id", "slot_key", "label", "order_index"],
    activity_raid_targets: ["id", "activity_id", "boss_id", "strategy_id", "strategy_version_id"],
    activity_signups: ["id", "activity_id", "status", "character_id"],
    activity_strategy_snapshots: [
      "id",
      "target_id",
      "source_version_id",
      "status",
      "assignment_mode",
      "revision",
      "created_at",
      "locked_at",
    ],
    activity_strategy_snapshot_blocks: [
      "id",
      "snapshot_id",
      "source_block_id",
      "type",
      "title",
      "order_index",
      "schema_version",
      "config",
      "markdown",
    ],
    activity_strategy_snapshot_tasks: [
      "id",
      "snapshot_id",
      "source_task_id",
      "task_type_id",
      "kind",
      "order_index",
      "label",
      "encounter_spell_id",
      "player_spell_id",
      "executor_signup_id",
      "fallback_signup_id",
      "target_signup_id",
      "executor_slot_key",
      "fallback_slot_key",
      "target_slot_key",
      "offset_ms",
      "window_ms",
      "repeat_rule",
      "phase_label",
      "occurrence",
      "reminder_ms",
      "notes",
      "people_snapshot",
    ],
    activity_strategy_snapshot_slots: [
      "id",
      "snapshot_id",
      "slot_key",
      "signup_id",
      "user_id_snapshot",
      "user_name_snapshot",
      "character_id_snapshot",
      "character_name_snapshot",
      "realm_name_snapshot",
      "class_id_snapshot",
      "class_name_snapshot",
      "spec_id_snapshot",
      "spec_name_snapshot",
      "group_no",
      "position_no",
      "order_index",
    ],
    bosses: ["id", "default_strategy_id"],
    boss_strategy_items: [
      "id",
      "strategy_id",
      "legacy_source_version_id",
      "legacy_source_block_id",
      "legacy_source_task_id",
      "kind",
      "order_index",
      "label",
      "task_type_id",
      "encounter_section_id",
      "player_spell_id",
      "description",
      "config",
      "schema_version",
    ],
    legacy_strategy_content_review_items: [
      "id",
      "strategy_id",
      "version_id",
      "source_type",
      "source_record_id",
      "reason",
      "payload",
    ],
    activity_strategy_task_executions: ["id", "target_id", "strategy_item_id", "revision"],
    activity_strategy_task_entries: ["id", "execution_id", "signup_id", "order_index", "occurrence"],
    game_spells: ["id", "spell_id"],
  };
  const optionalTables = new Set([
    "boss_strategy_items",
    "legacy_strategy_content_review_items",
    "activity_strategy_task_executions",
    "activity_strategy_task_entries",
  ]);
  const tableNames = Object.keys(requestedColumns);
  const metadata = await prisma.$queryRawUnsafe(
    `SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${tableNames.map(() => "?").join(",")})`,
    ...tableNames,
  );
  const existing = new Map(tableNames.map((table) => [table, new Set()]));
  for (const row of metadata) existing.get(row.TABLE_NAME)?.add(row.COLUMN_NAME);
  const schemaIssues = [];
  const expectedExpandColumns = {
    activity_raid_targets: new Set(["strategy_id"]),
  };
  const readTable = async (table, orderBy = []) => {
    const available = existing.get(table);
    if (!available?.size) {
      if (!optionalTables.has(table)) schemaIssues.push({ table, issue: "TABLE_MISSING" });
      return [];
    }
    const selected = requestedColumns[table].map((column) => {
      if (!available.has(column)) {
        if (!expectedExpandColumns[table]?.has(column)) {
          schemaIssues.push({ table, column, issue: "COLUMN_MISSING" });
        }
        return `NULL AS \`${column}\``;
      }
      return `\`${column}\``;
    });
    const ordering = orderBy.filter((column) => available.has(column));
    const data = await prisma.$queryRawUnsafe(
      `SELECT ${selected.join(", ")} FROM \`${table}\`${ordering.length ? ` ORDER BY ${ordering.map((column) => `\`${column}\``).join(", ")}` : ""}`,
    );
    return data;
  };
  const [
    strategies,
    versions,
    blocks,
    tasks,
    slots,
    targets,
    signups,
    snapshots,
    snapshotBlocks,
    snapshotTasks,
    snapshotSlots,
    bossDefaults,
    newItems,
    contentReviewItems,
    newExecutions,
    newEntries,
  ] = await Promise.all([
    readTable("boss_strategies", ["id"]),
    readTable("boss_strategy_versions", ["strategy_id", "version_no"]),
    readTable("boss_strategy_blocks", ["version_id", "order_index", "id"]),
    readTable("boss_strategy_tasks", ["version_id", "order_index", "id"]),
    readTable("boss_strategy_slots", ["version_id", "order_index", "id"]),
    readTable("activity_raid_targets", ["id"]),
    readTable("activity_signups", ["id"]),
    readTable("activity_strategy_snapshots", ["target_id"]),
    readTable("activity_strategy_snapshot_blocks", ["snapshot_id", "order_index", "id"]),
    readTable("activity_strategy_snapshot_tasks", ["snapshot_id", "order_index", "id"]),
    readTable("activity_strategy_snapshot_slots", ["snapshot_id", "order_index", "id"]),
    readTable("bosses", ["id"]),
    readTable("boss_strategy_items", ["strategy_id", "id"]),
    readTable("legacy_strategy_content_review_items", ["strategy_id", "version_id", "source_type", "source_record_id"]),
    readTable("activity_strategy_task_executions", ["target_id", "id"]),
    readTable("activity_strategy_task_entries", ["execution_id", "order_index", "id"]),
  ]);
  const referencedSpellIds = [
    ...new Set(snapshotTasks.flatMap((row) => (row.player_spell_id == null ? [] : [row.player_spell_id]))),
  ];
  const gameSpells = [];
  for (let index = 0; index < referencedSpellIds.length; index += 500) {
    const batch = referencedSpellIds.slice(index, index + 500);
    const spells = await prisma.$queryRawUnsafe(
      `SELECT id, spell_id FROM game_spells WHERE id IN (${batch.map(() => "?").join(", ")})`,
      ...batch,
    );
    gameSpells.push(...spells);
  }

  const defaultStrategyIds = new Set(
    bossDefaults.map((row) => String(row.default_strategy_id)).filter((id) => id !== "null"),
  );
  const strategyById = new Map(strategies.map((row) => [String(row.id), row]));
  const versionById = new Map(versions.map((row) => [String(row.id), row]));
  const blockById = new Map(blocks.map((row) => [String(row.id), row]));
  const taskById = new Map(tasks.map((row) => [String(row.id), row]));
  const snapshotByTarget = new Map(snapshots.map((row) => [String(row.target_id), row]));
  const strategySummary = strategies.map((strategy) => {
    const strategyId = String(strategy.id);
    const strategyVersions = versions.filter((version) => String(version.strategy_id) === strategyId);
    const published = strategyVersions.filter((version) => version.status === "PUBLISHED");
    const latestPublished = published.sort((a, b) => Number(b.version_no) - Number(a.version_no))[0] ?? null;
    const latestDraft =
      strategyVersions
        .filter((version) => version.status === "DRAFT")
        .sort((a, b) => Number(b.version_no) - Number(a.version_no))[0] ?? null;
    return {
      id: strategyId,
      bossId: String(strategy.boss_id),
      name: strategy.name,
      status: strategy.status,
      defaultForBoss: defaultStrategyIds.has(strategyId),
      versions: strategyVersions.map((version) => ({
        id: String(version.id),
        versionNo: Number(version.version_no),
        status: version.status,
        contentMode: version.content_mode,
        createdAt: toIso(version.created_at),
        publishedAt: toIso(version.published_at),
        blockCount: blocks.filter((row) => String(row.version_id) === String(version.id)).length,
        taskCount: tasks.filter((row) => String(row.version_id) === String(version.id)).length,
        slotCount: slots.filter((row) => String(row.version_id) === String(version.id)).length,
        blocks: blocks
          .filter((row) => String(row.version_id) === String(version.id))
          .map((row) => ({
            id: String(row.id),
            type: row.type,
            title: row.title,
            orderIndex: row.order_index,
            schemaVersion: row.schema_version,
            config: summarizeJson(row.config),
            markdown: summarizeText(row.markdown),
          })),
        tasks: tasks
          .filter((row) => String(row.version_id) === String(version.id))
          .map((row) => ({
            id: String(row.id),
            taskTypeId: row.task_type_id,
            kind: row.kind,
            orderIndex: row.order_index,
            label: row.label,
            encounterSpellId: row.encounter_spell_id,
            playerSpellId: row.player_spell_id,
            executorSlotKey: row.executor_slot_key,
            targetSlotKey: row.target_slot_key,
            fallbackSlotKey: row.fallback_slot_key,
            offsetMs: row.offset_ms,
            windowMs: row.window_ms,
            notes: summarizeText(row.notes),
          })),
      })),
      proposedInitialDefinitionVersionId: (latestPublished ?? latestDraft)?.id.toString() ?? null,
      newModelItems: newItems
        .filter((item) => String(item.strategy_id) === strategyId)
        .map((item) => ({
          id: String(item.id),
          kind: item.kind,
          label: item.label,
          legacyVersionId: item.legacy_source_version_id == null ? null : String(item.legacy_source_version_id),
          legacyBlockId: item.legacy_source_block_id == null ? null : String(item.legacy_source_block_id),
          legacyTaskId: item.legacy_source_task_id == null ? null : String(item.legacy_source_task_id),
        })),
      draftVersionsPreservedForReview:
        latestDraft && String(latestDraft.id) !== String(latestPublished?.id) ? [String(latestDraft.id)] : [],
      hasPublishedBaseline: Boolean(latestPublished),
    };
  });

  const mappingIssues = targets.flatMap((target) => {
    if (target.strategy_version_id == null) return [];
    const version = versionById.get(String(target.strategy_version_id));
    const strategy = version ? strategyById.get(String(version.strategy_id)) : null;
    const reason = !version
      ? "VERSION_MISSING"
      : !strategy
        ? "STRATEGY_MISSING"
        : String(strategy.boss_id) !== String(target.boss_id)
          ? "BOSS_MISMATCH"
          : target.strategy_id != null && String(target.strategy_id) !== String(strategy.id)
            ? "DIRECT_STRATEGY_DIFFERS_FROM_LEGACY"
            : null;
    return reason
      ? [
          {
            targetId: String(target.id),
            activityId: String(target.activity_id),
            targetBossId: String(target.boss_id),
            strategyVersionId: String(target.strategy_version_id),
            strategyId: strategy ? String(strategy.id) : null,
            strategyBossId: strategy ? String(strategy.boss_id) : null,
            reason,
          },
        ]
      : [];
  });

  const snapshotSummary = snapshots.map((snapshot) => {
    const snapshotId = String(snapshot.id);
    const target = targets.find((row) => String(row.id) === String(snapshot.target_id));
    const sourceVersion =
      snapshot.source_version_id == null ? null : versionById.get(String(snapshot.source_version_id));
    return {
      id: snapshotId,
      targetId: String(snapshot.target_id),
      activityId: target ? String(target.activity_id) : null,
      bossId: target ? String(target.boss_id) : null,
      strategyVersionId: sourceVersion ? String(sourceVersion.id) : null,
      strategyId: sourceVersion ? String(sourceVersion.strategy_id) : null,
      status: snapshot.status,
      assignmentMode: snapshot.assignment_mode,
      revision: snapshot.revision,
      blocks: snapshotBlocks
        .filter((row) => String(row.snapshot_id) === snapshotId)
        .map((row) => ({
          id: String(row.id),
          sourceBlockId: row.source_block_id == null ? null : String(row.source_block_id),
          type: row.type,
          title: row.title,
          orderIndex: row.order_index,
          schemaVersion: row.schema_version,
          config: summarizeJson(row.config),
          markdown: summarizeText(row.markdown),
        })),
      tasks: snapshotTasks
        .filter((row) => String(row.snapshot_id) === snapshotId)
        .map((row) => ({
          id: String(row.id),
          sourceTaskId: row.source_task_id == null ? null : String(row.source_task_id),
          kind: row.kind,
          label: row.label,
          orderIndex: row.order_index,
          executorSignupId: row.executor_signup_id == null ? null : String(row.executor_signup_id),
          fallbackSignupId: row.fallback_signup_id == null ? null : String(row.fallback_signup_id),
          targetSignupId: row.target_signup_id == null ? null : String(row.target_signup_id),
          offsetMs: row.offset_ms,
          windowMs: row.window_ms,
          notes: summarizeText(row.notes),
          hasPeopleSnapshot: Boolean(row.people_snapshot),
          peopleSnapshotSha256: row.people_snapshot == null ? null : sha256(JSON.stringify(row.people_snapshot)),
          executorSlotKey: row.executor_slot_key,
          fallbackSlotKey: row.fallback_slot_key,
          targetSlotKey: row.target_slot_key,
        })),
      slots: snapshotSlots
        .filter((row) => String(row.snapshot_id) === snapshotId)
        .map((row) => ({
          id: String(row.id),
          slotKey: row.slot_key,
          signupId: row.signup_id == null ? null : String(row.signup_id),
          hasFrozenIdentity: Boolean(row.user_name_snapshot || row.character_name_snapshot),
          hasSignupBinding: row.signup_id != null,
          characterIdSnapshot: row.character_id_snapshot == null ? null : String(row.character_id_snapshot),
          classIdSnapshot: row.class_id_snapshot,
          specIdSnapshot: row.spec_id_snapshot,
          groupNo: row.group_no,
          positionNo: row.position_no,
        })),
    };
  });
  const snapshotMigrationPreview = previewLegacySnapshotMigration({
    targets,
    snapshots,
    blocks: snapshotBlocks,
    tasks: snapshotTasks,
    sourceTasks: tasks,
    slots: snapshotSlots,
    strategyItems: newItems,
    signups,
    gameSpells,
    expandApplied: Boolean(existing.get("boss_strategy_items")?.size),
  });
  const unmappedActivityTargets = targets.filter((target) => !snapshotByTarget.has(String(target.id)));
  const legacyMappedBlocks = new Set(
    newItems.flatMap((item) => (item.legacy_source_block_id == null ? [] : [String(item.legacy_source_block_id)])),
  );
  const legacyMappedTasks = new Set(
    newItems.flatMap((item) => (item.legacy_source_task_id == null ? [] : [String(item.legacy_source_task_id)])),
  );
  const snapshotReconciliationIssues = [];
  for (const snapshot of snapshots) {
    const target = targets.find((row) => String(row.id) === String(snapshot.target_id));
    if (!target) {
      snapshotReconciliationIssues.push({
        snapshotId: String(snapshot.id),
        targetId: String(snapshot.target_id),
        reason: "TARGET_MISSING",
      });
      continue;
    }
    if (String(target.strategy_version_id ?? "") !== String(snapshot.source_version_id ?? "")) {
      snapshotReconciliationIssues.push({
        snapshotId: String(snapshot.id),
        targetId: String(target.id),
        reason: "SNAPSHOT_SOURCE_VERSION_DIFFERS_FROM_TARGET_VERSION",
        targetStrategyVersionId: target.strategy_version_id == null ? null : String(target.strategy_version_id),
        snapshotSourceVersionId: snapshot.source_version_id == null ? null : String(snapshot.source_version_id),
      });
    }
    const sourceVersionId = snapshot.source_version_id == null ? null : String(snapshot.source_version_id);
    for (const block of snapshotBlocks.filter((row) => String(row.snapshot_id) === String(snapshot.id))) {
      if (block.source_block_id == null) {
        snapshotReconciliationIssues.push({
          snapshotId: String(snapshot.id),
          targetId: String(target.id),
          snapshotBlockId: String(block.id),
          reason: "ACTIVITY_ONLY_BLOCK_HAS_NO_SOURCE",
        });
        continue;
      }
      const source = blockById.get(String(block.source_block_id));
      if (!source || String(source.version_id) !== sourceVersionId) {
        snapshotReconciliationIssues.push({
          snapshotId: String(snapshot.id),
          targetId: String(target.id),
          snapshotBlockId: String(block.id),
          sourceBlockId: String(block.source_block_id),
          reason: "SOURCE_BLOCK_VERSION_MISMATCH",
        });
      }
    }
    for (const task of snapshotTasks.filter((row) => String(row.snapshot_id) === String(snapshot.id))) {
      if (task.source_task_id == null) {
        snapshotReconciliationIssues.push({
          snapshotId: String(snapshot.id),
          targetId: String(target.id),
          snapshotTaskId: String(task.id),
          reason: "ACTIVITY_ONLY_TASK_HAS_NO_SOURCE",
        });
        continue;
      }
      const source = taskById.get(String(task.source_task_id));
      if (!source || String(source.version_id) !== sourceVersionId) {
        snapshotReconciliationIssues.push({
          snapshotId: String(snapshot.id),
          targetId: String(target.id),
          snapshotTaskId: String(task.id),
          sourceTaskId: String(task.source_task_id),
          reason: "SOURCE_TASK_VERSION_MISMATCH",
        });
      }
    }
  }

  const audit = {
    auditVersion: 2,
    generatedAt: new Date().toISOString(),
    mode: "READ_ONLY",
    writesDatabase: false,
    expandState: existing.get("boss_strategy_items")?.size ? "APPLIED" : "NOT_APPLIED",
    additiveModels: {
      strategyItems: newItems.length,
      mappedLegacyBlocks: legacyMappedBlocks.size,
      mappedLegacyTasks: legacyMappedTasks.size,
      contentReviewItems: contentReviewItems.length,
      activityExecutions: newExecutions.length,
      executionEntries: newEntries.length,
    },
    tables: {
      strategies: strategies.length,
      versions: versions.length,
      strategyBlocks: blocks.length,
      strategyTasks: tasks.length,
      strategySlots: slots.length,
      activityTargets: targets.length,
      snapshots: snapshots.length,
      snapshotBlocks: snapshotBlocks.length,
      snapshotTasks: snapshotTasks.length,
      snapshotSlots: snapshotSlots.length,
    },
    strategies: strategySummary,
    schemaIssues,
    activityTargetsWithoutSnapshot: unmappedActivityTargets.map((target) => ({
      targetId: String(target.id),
      activityId: String(target.activity_id),
      bossId: String(target.boss_id),
    })),
    mappingIssues,
    snapshotReconciliationIssues,
    snapshotMigrationPreview,
    snapshots: snapshotSummary,
    decisionRequired:
      mappingIssues.length > 0 ||
      snapshotReconciliationIssues.length > 0 ||
      snapshotMigrationPreview.issueCount > 0 ||
      schemaIssues.length > 0 ||
      strategySummary.some((strategy) => strategy.draftVersionsPreservedForReview.length > 0),
  };
  return includeSource ? { audit, snapshotBlocks, snapshots } : audit;
}

function toIso(value) {
  return value instanceof Date ? value.toISOString() : value == null ? null : String(value);
}

function summarizeText(value) {
  if (value == null) return { present: false, characterCount: 0, sha256: null };
  const text = String(value);
  return { present: true, characterCount: text.length, sha256: sha256(text) };
}

function summarizeJson(value) {
  return summarizeText(value == null ? null : JSON.stringify(value));
}

function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

async function main() {
  const prisma = new PrismaClient();
  try {
    const audit = await prisma.$transaction((tx) => buildAudit(tx), {
      isolationLevel: "RepeatableRead",
      timeout: 60_000,
    });
    const output = `${JSON.stringify(audit, (_key, value) => (typeof value === "bigint" ? value.toString() : value), 2)}\n`;
    const outputIndex = process.argv.indexOf("--output");
    if (outputIndex >= 0) {
      const target = process.argv[outputIndex + 1];
      if (!target || target.startsWith("--")) throw new Error("--output requires a file path");
      await writeFile(path.resolve(target), output, "utf8");
    }
    process.stdout.write(output);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
