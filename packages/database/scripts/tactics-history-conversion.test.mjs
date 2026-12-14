import assert from "node:assert/strict";
import test from "node:test";
import { emptyTiptapNoteDocument } from "@ttz/contracts";
import { assertConvertedRowsPresent } from "./tactics-convert-history.mjs";
import {
  assertHistoryConversionReviewComplete,
  buildHistoryConversion,
  projectLegacyNote,
} from "./tactics-history-conversion.mjs";

const entry = {
  signupId: "4",
  orderIndex: 0,
  offsetMs: 0,
  windowMs: null,
  phaseLabel: null,
  occurrence: 0,
  reminderMs: null,
};

function fixture() {
  return {
    audit: {
      expandState: "APPLIED",
      schemaIssues: [],
      mappingIssues: [],
      snapshotReconciliationIssues: [],
      snapshotMigrationPreview: {
        snapshots: [
          {
            targetId: "1",
            snapshotId: "2",
            issueCodes: [],
            positioningProjection: [],
            executionPlans: [
              {
                kind: "ASSIGNMENT",
                strategyItemId: "3",
                issueCodes: [],
                sourceSnapshotTaskIds: ["5"],
                proposedEntries: [{ ...entry, sourceSnapshotTaskId: "5" }],
              },
            ],
          },
        ],
      },
    },
    snapshots: [{ id: 2n, created_at: new Date("2026-11-25T12:00:00.000Z"), locked_at: null }],
    snapshotBlocks: [
      { id: 6n, snapshot_id: 2n, order_index: 0, type: "NOTES", title: "P1", markdown: "先集合\n再开怪" },
    ],
    executions: [],
    notes: [],
  };
}

test("safely converts plain notes in legacy order and leaves rich Markdown for review", () => {
  const blocks = [{ id: 3, order_index: 3, title: "P2", markdown: "治疗集合" }, ...fixture().snapshotBlocks];
  const { document } = projectLegacyNote(blocks);
  assert.deepEqual(
    document.content.map((block) => block.content[0].text),
    ["P1", "先集合", "再开怪", "P2", "治疗集合"],
  );
  for (const markdown of [
    "**强调**",
    "![图](https://example.test/a.png)",
    "<img src=x>",
    "- 条目",
    "# 标题",
    "x".repeat(20_001),
  ]) {
    assert.ok(projectLegacyNote([{ ...blocks[0], markdown }]).reason);
  }
});

test("projects approved entries and notes with source IDs but does not expose note bodies in the report", () => {
  const source = fixture();
  source.notes = [{ id: 7n, targetId: 1n, revision: 0, contentJson: emptyTiptapNoteDocument, _count: { drafts: 0 } }];
  const result = buildHistoryConversion(source);
  assert.deepEqual(result.plan.counts, {
    oldSnapshots: 1,
    executionInserts: 1,
    entryInserts: 1,
    noteWrites: 1,
    reviewRequired: 0,
  });
  assert.deepEqual(result.executionWrites[0].entries, [entry]);
  assert.equal(result.plan.targets[0].note.state, "FILL_PLACEHOLDER");
  assert.equal(result.noteWrites[0].previousId, "7");
  assert.equal(result.noteWrites[0].updatedAt, "2026-11-25T12:00:00.000Z");
  assert.doesNotMatch(JSON.stringify(result.plan), /先集合|再开怪/);
  assert.match(result.reviewSha256, /^[0-9a-f]{64}$/);
  assert.equal(result.reviewSha256, buildHistoryConversion(source).reviewSha256);
  source.snapshotBlocks[0].markdown += "\n晚点集合";
  assert.notEqual(result.reviewSha256, buildHistoryConversion(source).reviewSha256);
});

test("never overwrites live notes, drafts or execution entries and treats identical rows as already present", () => {
  const source = fixture();
  const untouched = buildHistoryConversion(source);
  source.notes = [{ id: 7n, targetId: 1n, revision: 0, contentJson: emptyTiptapNoteDocument, _count: { drafts: 1 } }];
  source.executions = [{ targetId: 1n, strategyItemId: 3n, notes: "手工更新", entries: [] }];
  const keep = buildHistoryConversion(source);
  assert.equal(keep.plan.targets[0].note.state, "KEEP_EXISTING_NOTE_OR_DRAFT");
  assert.equal(keep.plan.targets[0].executions[0].state, "KEEP_EXISTING_EXECUTION");
  assert.equal(keep.executionWrites.length + keep.noteWrites.length, 0);
  source.notes[0] = {
    ...source.notes[0],
    revision: 1,
    contentJson: untouched.noteWrites[0].content,
    _count: { drafts: 0 },
  };
  source.executions[0] = { ...source.executions[0], notes: null, entries: [{ ...entry, signupId: 4n }] };
  const repeat = buildHistoryConversion(source);
  assert.equal(repeat.plan.targets[0].note.state, "ALREADY_PRESENT");
  assert.equal(repeat.plan.targets[0].executions[0].state, "ALREADY_PRESENT");
  assert.equal(repeat.executionWrites.length + repeat.noteWrites.length, 0);
  assert.doesNotThrow(() => assertConvertedRowsPresent(untouched, repeat));
  assert.throws(() => assertConvertedRowsPresent(untouched, keep), /对账失败/);
});

test("isolates unconvertible assignments and never transfers task notes into the Boss note", () => {
  const source = fixture();
  source.audit.snapshotMigrationPreview.snapshots[0].executionPlans[0].issueCodes = [
    "LEGACY_TARGET_ROLE_NOT_REPRESENTABLE",
  ];
  const result = buildHistoryConversion(source);
  assert.equal(result.plan.targets[0].executions[0].state, "REVIEW_REQUIRED");
  assert.equal(result.executionWrites.length, 0);
  assert.equal(result.noteWrites.length, 1);
});

test("does not create empty execution rows when the legacy snapshot contains no activity-specific assignments", () => {
  const source = fixture();
  source.audit.snapshotMigrationPreview.snapshots[0].executionPlans[0].proposedEntries = [];
  const result = buildHistoryConversion(source);
  assert.equal(result.plan.counts.executionInserts, 0);
  assert.equal(result.plan.targets[0].executions[0].state, "NO_ACTIVITY_EXECUTION_DATA");
  assert.equal(result.executionWrites.length, 0);
  assert.doesNotThrow(() => assertHistoryConversionReviewComplete(result.plan));
});

test("refuses conversion when positional/source reconciliation still needs human review", () => {
  const source = fixture();
  source.audit.snapshotMigrationPreview.snapshots[0].positioningProjection.push({
    matchesCurrentDefinition: false,
  });
  const result = buildHistoryConversion(source);
  assert.equal(result.plan.counts.reviewRequired, 1);
  assert.throws(() => assertHistoryConversionReviewComplete(result.plan), /需要人工处理/);
});
