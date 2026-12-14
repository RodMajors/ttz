import { createHash } from "node:crypto";
import { readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { PrismaClient } from "../generated/client/index.js";
import { buildAudit } from "./audit-tactics-migration.mjs";
import { assertHistoryConversionReviewComplete, buildHistoryConversion } from "./tactics-history-conversion.mjs";
import { validateLocalApplyTarget } from "./wowdata-apply.mjs";

const archiveTables = [
  "boss_strategies",
  "boss_strategy_items",
  "boss_strategy_versions",
  "boss_strategy_blocks",
  "boss_strategy_tasks",
  "boss_strategy_slots",
  "activity_strategy_snapshots",
  "activity_strategy_snapshot_blocks",
  "activity_strategy_snapshot_tasks",
  "activity_strategy_snapshot_slots",
  "legacy_strategy_content_review_items",
  "legacy_activity_strategy_mapping_issues",
];
const sha256 = (content) => createHash("sha256").update(content).digest("hex");
const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));

async function assertArchiveOutsideRepository(archive, exists) {
  const resolved = path.resolve(archive);
  const target = exists
    ? await realpath(resolved)
    : path.join(await realpath(path.dirname(resolved)), path.basename(resolved));
  const relative = path.relative(await realpath(repositoryRoot), target);
  if (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`)) {
    throw new Error("历史归档内含敏感正文和角色快照，请使用仓库之外的路径");
  }
}

/** Fixed-format archive; retains original IDs, JSON, notes and frozen people, never logs them to stdout. */
async function readArchive(tx, snapshotCount) {
  const tables = {};
  for (const table of archiveTables) {
    const key = table === "legacy_activity_strategy_mapping_issues" ? "target_id" : "id";
    tables[table] = await tx.$queryRawUnsafe(`SELECT * FROM \`${table}\` ORDER BY \`${key}\``);
  }
  tables.activity_raid_targets = await tx.$queryRaw`SELECT * FROM activity_raid_targets ORDER BY id`;
  const relevantSignupIds = new Set();
  for (const snapshot of tables.activity_strategy_snapshots) {
    for (const slot of tables.activity_strategy_snapshot_slots.filter((row) => row.snapshot_id === snapshot.id)) {
      if (slot.signup_id != null) relevantSignupIds.add(BigInt(slot.signup_id));
    }
    for (const task of tables.activity_strategy_snapshot_tasks.filter((row) => row.snapshot_id === snapshot.id)) {
      for (const role of ["executor_signup_id", "fallback_signup_id", "target_signup_id"]) {
        if (task[role] != null) relevantSignupIds.add(BigInt(task[role]));
      }
    }
  }
  const signupIds = [...relevantSignupIds];
  tables.activity_signups = [];
  for (let index = 0; index < signupIds.length; index += 500) {
    tables.activity_signups.push(
      ...(await tx.activitySignup.findMany({
        where: { id: { in: signupIds.slice(index, index + 500) } },
        orderBy: { id: "asc" },
        include: { events: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
      })),
    );
  }
  tables.activity_signup_events = tables.activity_signups.flatMap((signup) => signup.events ?? []);
  tables.snapshot_notes = tables.activity_strategy_snapshot_blocks
    .filter((block) => block.type === "NOTES")
    .map((block) => ({
      id: block.id,
      snapshot_id: block.snapshot_id,
      source_block_id: block.source_block_id,
      title: block.title,
      order_index: block.order_index,
      markdown: block.markdown,
    }));
  tables.activity_drafts = await tx.activityBossNoteDraft.findMany({
    where: { note: { targetId: { in: tables.activity_raid_targets.map(({ id }) => BigInt(id)) } } },
    select: { noteId: true, userId: true, draftRevision: true, baseNoteRevision: true, updatedAt: true },
  });
  if (tables.activity_strategy_snapshots.length !== snapshotCount) throw new Error("历史快照归档行数与审计不一致");
  return `${JSON.stringify({ archiveVersion: 1, tables }, (_key, value) => (typeof value === "bigint" ? value.toString() : value), 2)}\n`;
}

export async function inspectHistoryConversion(tx) {
  const source = await buildAudit(tx, { includeSource: true });
  const targetIds = source.snapshots.map(({ target_id }) => BigInt(target_id));
  const executions = await tx.activityStrategyTaskExecution.findMany({
    where: { targetId: { in: targetIds } },
    select: {
      targetId: true,
      strategyItemId: true,
      notes: true,
      entries: {
        orderBy: [{ orderIndex: "asc" }, { id: "asc" }],
        select: {
          signupId: true,
          orderIndex: true,
          offsetMs: true,
          windowMs: true,
          phaseLabel: true,
          occurrence: true,
          reminderMs: true,
        },
      },
    },
  });
  const notes = await tx.activityBossNote.findMany({
    where: { targetId: { in: targetIds } },
    select: { id: true, targetId: true, revision: true, contentJson: true, _count: { select: { drafts: true } } },
  });
  const conversion = buildHistoryConversion({ ...source, executions, notes });
  const archive = await readArchive(tx, source.snapshots.length);
  const archiveSha256 = sha256(archive);
  return {
    ...conversion,
    archive,
    archiveSha256,
    confirmSha256: sha256(`${archiveSha256}:${conversion.reviewSha256}`),
    sourceCounts: {
      strategies: source.audit.tables.strategies,
      strategyItems: source.audit.additiveModels.strategyItems,
      versions: source.audit.tables.versions,
      snapshots: source.audit.tables.snapshots,
      snapshotBlocks: source.audit.tables.snapshotBlocks,
      snapshotTasks: source.audit.tables.snapshotTasks,
      snapshotSlots: source.audit.tables.snapshotSlots,
      targets: source.audit.tables.activityTargets,
      reviewItems: source.audit.additiveModels.contentReviewItems,
      mappingIssues: source.audit.mappingIssues.length,
    },
  };
}

export async function applyHistoryConversion(tx, conversion) {
  assertHistoryConversionReviewComplete(conversion.plan);
  const { executionWrites, noteWrites } = conversion;
  for (const { targetId, strategyItemId, entries, updatedAt } of executionWrites) {
    await tx.activityStrategyTaskExecution.create({
      data: {
        targetId: BigInt(targetId),
        strategyItemId: BigInt(strategyItemId),
        ...(updatedAt ? { updatedAt } : {}),
        entries: {
          create: entries.map(({ signupId, ...rest }) => ({
            ...rest,
            signupId: BigInt(signupId),
            ...(updatedAt ? { assignedAt: updatedAt } : {}),
          })),
        },
      },
    });
  }
  for (const { targetId, previousId, content, updatedAt } of noteWrites) {
    const data = { contentJson: content, revision: 1, ...(updatedAt ? { updatedAt } : {}) };
    if (previousId) {
      const { count } = await tx.activityBossNote.updateMany({
        where: { id: BigInt(previousId), revision: 0, drafts: { none: {} } },
        data,
      });
      if (count !== 1) throw new Error(`活动目标 ${targetId} 的笔记已经变化，请重新审核`);
    } else await tx.activityBossNote.create({ data: { ...data, targetId: BigInt(targetId) } });
  }
  const counts = conversion.sourceCounts;
  await tx.tacticsHistoryArchiveReceipt.upsert({
    where: { archiveSha256: conversion.archiveSha256 },
    create: {
      archiveSha256: conversion.archiveSha256,
      reviewSha256: conversion.reviewSha256,
      sourceStrategyCount: counts.strategies,
      sourceStrategyItemCount: counts.strategyItems,
      sourceVersionCount: counts.versions,
      sourceSnapshotCount: counts.snapshots,
      sourceSnapshotBlockCount: counts.snapshotBlocks,
      sourceSnapshotTaskCount: counts.snapshotTasks,
      sourceSnapshotSlotCount: counts.snapshotSlots,
      sourceTargetCount: counts.targets,
      sourceReviewItemCount: counts.reviewItems,
      sourceMappingIssueCount: counts.mappingIssues,
    },
    update: { reviewSha256: conversion.reviewSha256 },
  });
  const checked = await inspectHistoryConversion(tx);
  if (checked.archiveSha256 !== conversion.archiveSha256 || checked.executionWrites.length || checked.noteWrites.length)
    throw new Error("转换后对账不一致，本次写入已取消");
  assertConvertedRowsPresent(conversion, checked);
}

async function main() {
  const args = parseArgs({
    options: {
      help: { type: "boolean" },
      archive: { type: "string" },
      output: { type: "string" },
      apply: { type: "boolean" },
      "confirm-sha256": { type: "string" },
    },
  }).values;
  if (args.help) {
    process.stdout.write(
      "tactics:convert-history [--output <report.json>] [--archive <new-file.json>]\n" +
        "tactics:convert-history --apply --archive <reviewed-file.json> --confirm-sha256 <review-hash>\n",
    );
    return;
  }
  if (args.apply && (!args.archive || !/^[a-f0-9]{64}$/.test(args["confirm-sha256"] ?? "") || args.output)) {
    throw new Error(
      "转换写入必须明确提供 --apply --archive <已归档文件> --confirm-sha256 <审阅指纹>，不能同时传 --output",
    );
  }
  if (!args.apply && args["confirm-sha256"]) throw new Error("--confirm-sha256 仅用于 --apply");
  if (args.archive) await assertArchiveOutsideRepository(args.archive, Boolean(args.apply));
  if (process.env.NODE_ENV === "production") throw new Error("复核及转换命令只用于本机维护环境");
  validateLocalApplyTarget(process.env.DATABASE_URL, "ttz");
  if (new URL(process.env.DATABASE_URL).protocol !== "mysql:") throw new Error("数据库必须为本机 MySQL ttz");
  const archiveFingerprint = args.apply ? sha256(await readFile(args.archive)) : null;
  const prisma = new PrismaClient();
  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const conversion = await inspectHistoryConversion(tx);
        if (args.apply) {
          if (conversion.archiveSha256 !== archiveFingerprint || conversion.confirmSha256 !== args["confirm-sha256"]) {
            throw new Error("历史数据或转换计划已变化，或归档文件与当前历史不一致；请重新生成并审核");
          }
          await applyHistoryConversion(tx, conversion);
        }
        return conversion;
      },
      { isolationLevel: args.apply ? "Serializable" : "RepeatableRead", timeout: 60_000 },
    );
    if (!args.apply && args.archive)
      await writeFile(args.archive, result.archive, { encoding: "utf8", flag: "wx", mode: 0o600 });
    const { plan, archiveSha256, confirmSha256, sourceCounts } = result;
    if (args.apply) {
      const receipt = await prisma.tacticsHistoryArchiveReceipt.findUniqueOrThrow({
        where: { archiveSha256 },
        select: { id: true },
      });
      process.stderr.write(`旧战术历史归档回执 ID: ${receipt.id}\n`);
    }
    const output = `${JSON.stringify({ applied: Boolean(args.apply), archiveSha256, sourceCounts, confirmSha256, ...plan }, null, 2)}\n`;
    if (args.output) await writeFile(args.output, output, { encoding: "utf8", flag: "wx", mode: 0o600 });
    process.stdout.write(output);
  } finally {
    await prisma.$disconnect();
  }
}

/** A missing or divergent row must prevent the conversion transaction from committing. */
export function assertConvertedRowsPresent(before, after) {
  const targets = new Map(after.plan.targets.map((target) => [target.targetId, target]));
  for (const { targetId, strategyItemId } of before.executionWrites) {
    if (
      !targets
        .get(targetId)
        ?.executions.some((item) => item.strategyItemId === strategyItemId && item.state === "ALREADY_PRESENT")
    ) {
      throw new Error(`活动目标 ${targetId} 的任务 ${strategyItemId} 转换后对账失败`);
    }
  }
  for (const { targetId } of before.noteWrites) {
    if (targets.get(targetId)?.note.state !== "ALREADY_PRESENT") {
      throw new Error(`活动目标 ${targetId} 的 Boss 笔记转换后对账失败`);
    }
  }
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
