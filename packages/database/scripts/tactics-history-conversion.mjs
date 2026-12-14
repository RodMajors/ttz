import { createHash } from "node:crypto";
import { activityTacticExecutionSaveSchema, emptyTiptapNoteDocument, tiptapNoteDocumentSchema } from "@ttz/contracts";

const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const snapshotTaskKinds = new Set(["ASSIGNMENT", "SEQUENCE", "TIMELINE"]);
const asInstant = (value) => value?.toISOString?.() ?? null;

/** Convert ordered, plain-text legacy note blocks without interpreting HTML, links or attachments. */
export function projectLegacyNote(blocks) {
  const content = [];
  for (const block of [...blocks].sort(byOrder)) {
    const markdown = block.markdown ?? "";
    if (
      block.config != null ||
      /[\\`*_~<>[\]|]|^[ \t]*(?:#|[-+](?:\s|$)|\d+[.)](?:\s|$)|={3,}\s*$|---)|^(?: {4}|\t)/m.test(markdown)
    ) {
      return { reason: "MARKDOWN_OR_BLOCK_CONFIG_NEEDS_MANUAL_REVIEW" };
    }
    if (block.title)
      content.push({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: block.title }] });
    for (const line of markdown.split(/\r\n|\r|\n/)) {
      content.push(line ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" });
    }
  }
  const result = tiptapNoteDocumentSchema.safeParse({ type: "doc", content });
  return result.success ? { document: result.data } : { reason: "NOTE_EXCEEDS_TIPTAP_LIMITS" };
}

function byOrder(left, right) {
  const leftId = BigInt(left.id);
  const rightId = BigInt(right.id);
  return left.order_index - right.order_index || (leftId < rightId ? -1 : leftId > rightId ? 1 : 0);
}

/** Form a reviewable conversion; collisions never overwrite live executions, notes or drafts. */
export function buildHistoryConversion({ audit, snapshotBlocks, snapshots, executions, notes }) {
  if (audit.expandState !== "APPLIED" || audit.schemaIssues.length) {
    throw new Error("先完成战术 expand 迁移并解决缺失的表/列，再转换历史数据");
  }
  const history = audit.snapshotMigrationPreview.snapshots;
  const liveExecutions = new Map(executions.map((row) => [`${row.targetId}:${row.strategyItemId}`, row]));
  const liveNotes = new Map(notes.map((row) => [String(row.targetId), row]));
  const snapshotById = new Map(snapshots.map((row) => [String(row.id), row]));
  const noteBlocks = Map.groupBy(
    snapshotBlocks.filter((row) => row.type === "NOTES"),
    (row) => String(row.snapshot_id),
  );

  const executionWrites = [];
  const noteWrites = [];
  const targets = history.map((target) => {
    const snapshot = snapshotById.get(target.snapshotId);
    const targetConflicts = [...audit.mappingIssues, ...audit.snapshotReconciliationIssues].filter(
      (issue) => issue.targetId === target.targetId,
    );
    const invalidTarget =
      target.issueCodes.includes("DIRECT_STRATEGY_NOT_BACKFILLED") ||
      targetConflicts.some((issue) =>
        [
          "TARGET_MISSING",
          "SNAPSHOT_SOURCE_VERSION_DIFFERS_FROM_TARGET_VERSION",
          "VERSION_MISSING",
          "STRATEGY_MISSING",
          "BOSS_MISMATCH",
          "DIRECT_STRATEGY_DIFFERS_FROM_LEGACY",
        ].includes(issue.reason),
      );
    const updatedAt = asInstant(snapshot?.locked_at ?? snapshot?.created_at);
    const executions = target.executionPlans.map((execution) => {
      const { strategyItemId, issueCodes, sourceSnapshotTaskIds, proposedEntries } = execution;
      const row = { strategyItemId, sourceSnapshotTaskIds };
      const badSource = targetConflicts.some(
        (conflict) =>
          conflict.reason === "SOURCE_TASK_VERSION_MISMATCH" && sourceSnapshotTaskIds.includes(conflict.snapshotTaskId),
      );
      if (
        invalidTarget ||
        badSource ||
        !strategyItemId ||
        issueCodes.length ||
        !snapshotTaskKinds.has(execution.kind)
      ) {
        return {
          ...row,
          state: "REVIEW_REQUIRED",
          reasons: [
            ...issueCodes,
            ...(invalidTarget ? ["TARGET_CONFLICT"] : []),
            ...(badSource ? ["SOURCE_TASK_VERSION_MISMATCH"] : []),
            ...(!snapshotTaskKinds.has(execution.kind) ? ["UNSUPPORTED_KIND"] : []),
          ],
        };
      }
      const result = activityTacticExecutionSaveSchema.safeParse({
        revision: 0,
        notes: null,
        entries: proposedEntries.map(({ sourceSnapshotTaskId: _source, ...entry }) => entry),
      });
      if (!result.success) return { ...row, state: "REVIEW_REQUIRED", reasons: ["EXECUTION_EXCEEDS_CURRENT_CONTRACT"] };
      const { entries } = result.data;
      const existing = liveExecutions.get(`${target.targetId}:${strategyItemId}`);
      if (existing) {
        const existingEntries = existing.entries.map((entry) => ({ ...entry, signupId: String(entry.signupId) }));
        return {
          ...row,
          state:
            existing.notes == null && hash(canonicalize(existingEntries)) === hash(canonicalize(entries))
              ? "ALREADY_PRESENT"
              : "KEEP_EXISTING_EXECUTION",
          entryCount: entries.length,
          proposedEntries,
        };
      }
      if (entries.length === 0) {
        return { ...row, state: "NO_ACTIVITY_EXECUTION_DATA", entryCount: 0 };
      }
      executionWrites.push({ targetId: target.targetId, strategyItemId, entries, updatedAt });
      return { ...row, state: "INSERT", entryCount: entries.length, proposedEntries };
    });

    let note = { state: "NO_LEGACY_NOTE", sourceBlockIds: [] };
    const blocks = noteBlocks.get(target.snapshotId) ?? [];
    if (blocks.length) {
      const sourceBlockIds = blocks.map((block) => String(block.id));
      const projected = invalidTarget ? { reason: "TARGET_CONFLICT" } : projectLegacyNote(blocks);
      if (projected.reason) {
        note = { state: "REVIEW_REQUIRED", sourceBlockIds, reason: projected.reason };
      } else {
        const documentSha256 = hash(canonicalize(projected.document));
        const prior = liveNotes.get(target.targetId);
        const priorHash = prior ? hash(canonicalize(prior.contentJson)) : null;
        const hasDrafts = Boolean(prior?._count.drafts);
        const isPlaceholder = prior?.revision === 0 && priorHash === hash(canonicalize(emptyTiptapNoteDocument));
        if (priorHash === documentSha256) note = { state: "ALREADY_PRESENT", sourceBlockIds, documentSha256 };
        else if ((prior && !isPlaceholder) || hasDrafts)
          note = { state: "KEEP_EXISTING_NOTE_OR_DRAFT", sourceBlockIds, documentSha256 };
        else {
          note = { state: prior ? "FILL_PLACEHOLDER" : "INSERT", sourceBlockIds, documentSha256 };
          noteWrites.push({
            targetId: target.targetId,
            previousId: prior?.id.toString() ?? null,
            content: projected.document,
            updatedAt,
          });
        }
      }
    }
    return {
      snapshotId: target.snapshotId,
      targetId: target.targetId,
      positioning: target.positioningProjection,
      executions,
      note,
      issueCodes: target.issueCodes,
      targetConflicts,
    };
  });
  const plan = {
    version: 1,
    counts: {
      oldSnapshots: history.length,
      executionInserts: executionWrites.length,
      entryInserts: executionWrites.reduce((n, row) => n + row.entries.length, 0),
      noteWrites: noteWrites.length,
      reviewRequired: targets.reduce(
        (count, target) =>
          count +
          target.executions.filter((execution) =>
            ["REVIEW_REQUIRED", "KEEP_EXISTING_EXECUTION"].includes(execution.state),
          ).length +
          Number(["REVIEW_REQUIRED", "KEEP_EXISTING_NOTE_OR_DRAFT"].includes(target.note.state)) +
          target.targetConflicts.length +
          target.issueCodes.length +
          target.positioning.filter((item) => !item.matchesCurrentDefinition).length,
        0,
      ),
    },
    targets,
  };
  return { plan, reviewSha256: hash(canonicalize({ plan, executionWrites, noteWrites })), executionWrites, noteWrites };
}

/** Stop destructive follow-up when source data cannot be represented without a human decision. */
export function assertHistoryConversionReviewComplete(plan) {
  if (plan.counts.reviewRequired > 0) {
    throw new Error(`历史转换计划仍有 ${plan.counts.reviewRequired} 项需要人工处理，不能转换或退役旧结构`);
  }
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonicalize(value[key])]),
    );
  }
  return value;
}
