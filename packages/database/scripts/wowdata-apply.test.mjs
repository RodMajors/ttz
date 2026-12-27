import assert from "node:assert/strict";
import test from "node:test";
import {
  applyWowDataAssetRefresh,
  applyWowDataPlan,
  assertApplyConfirmation,
  buildStalePruneQuery,
  upsertRows,
  validateLocalApplyTarget,
  validateStagedRelationships,
} from "./wowdata-apply.mjs";

const plan = { applyEligible: true, planSha256: "a".repeat(64) };

test("requires explicit apply, expected local DB identity and the exact reviewed plan hash", () => {
  assert.throws(() => assertApplyConfirmation(plan, {}), /explicit --apply/);
  assert.throws(
    () => assertApplyConfirmation(plan, { apply: true, reconcileFullBuild: true, expectedDatabase: "ttz" }),
    /confirm-plan-sha256/,
  );
  assert.throws(
    () =>
      assertApplyConfirmation(plan, {
        apply: true,
        reconcileFullBuild: true,
        expectedDatabase: "ttz",
        confirmPlanSha256: "b".repeat(64),
      }),
    /exactly match/,
  );
  assert.throws(
    () =>
      assertApplyConfirmation(plan, {
        apply: true,
        reconcileFullBuild: true,
        expectedDatabase: "other",
        confirmPlanSha256: plan.planSha256,
      }),
    /only accepts --expected-database ttz/,
  );
  assert.doesNotThrow(() =>
    assertApplyConfirmation(plan, {
      apply: true,
      reconcileFullBuild: true,
      expectedDatabase: "ttz",
      confirmPlanSha256: plan.planSha256,
    }),
  );
  assert.throws(
    () =>
      assertApplyConfirmation(plan, {
        apply: true,
        reconcileFullBuild: true,
        expectedDatabase: "ttz",
        confirmPlanSha256: "f".repeat(64),
        reviewedPlanSha256: "e".repeat(64),
      }),
    /reviewed plan file fingerprint/,
  );
});

test("asset refresh requires only explicit apply and exact reviewed local database confirmation", () => {
  assert.throws(
    () =>
      assertApplyConfirmation(
        { ...plan, applyEligible: true },
        { apply: true, assetRefreshOnly: true, expectedDatabase: "ttz", confirmPlanSha256: "b".repeat(64) },
      ),
    /exactly match/u,
  );
  assert.doesNotThrow(() =>
    assertApplyConfirmation(
      { ...plan, applyEligible: true },
      {
        apply: true,
        assetRefreshOnly: true,
        expectedDatabase: "ttz",
        confirmPlanSha256: plan.planSha256,
      },
    ),
  );
});

test("asset refresh updates only matching current-build COS keys and audits the mapping hash", async () => {
  const executeCalls = [];
  const updateRunCalls = [];
  const execute = async (...args) => {
    executeCalls.push(args);
    return 1;
  };
  const updateRun = async (...args) => {
    updateRunCalls.push(args);
  };
  const tx = {
    $queryRawUnsafe: async () => [
      {
        id: 123n,
        sourceBuild: "12.1.71401",
        locale: "zhCN",
        manifestSha256: "a".repeat(64),
        summary: { existing: true },
      },
    ],
    $executeRawUnsafe: execute,
    gameDataSyncRun: { update: updateRun },
  };
  const prisma = {
    $transaction: async (callback, options) => {
      assert.deepEqual(options, { isolationLevel: "Serializable", maxWait: 30_000, timeout: 600_000 });
      return callback(tx);
    },
  };
  const input = {
    applyEligible: true,
    clientBuild: "12.1.71401",
    locale: "zhCN",
    manifestSha256: "a".repeat(64),
    cosKeyManifestSha256: "b".repeat(64),
    planSha256: "c".repeat(64),
    rows: {
      journalInstances: [{ journalInstanceId: 1, backgroundFileId: 100, backgroundAssetKey: "Interface/BG/Raid.png" }],
      encounterSections: [
        { journalEncounterSectionId: 2, iconFileDataId: 101, iconAssetKey: "Interface/ICONS/Boss.png" },
      ],
      spells: [{ spellId: 3, spellIconFileDataId: 102, iconAssetKey: "Interface/ICONS/Spell.png" }],
      spellVariants: [
        { spellId: 3, difficultyId: 0, spellIconFileDataId: 102, iconAssetKey: "Interface/ICONS/Spell.png" },
      ],
    },
  };

  const result = await applyWowDataAssetRefresh(prisma, input);

  assert.equal(executeCalls.length, 4);
  assert.match(executeCalls[0][0], /UPDATE `game_journal_instances`/u);
  assert.match(executeCalls[3][0], /UPDATE `game_spell_variants`/u);
  assert.ok(executeCalls[0].includes("Interface/BG/Raid.png"));
  assert.equal(updateRunCalls[0][0].where.id, 123n);
  assert.equal(updateRunCalls[0][0].data.summary.existing, true);
  assert.equal(updateRunCalls[0][0].data.summary.lastAssetKeyRefresh.cosKeyManifestSha256, "b".repeat(64));
  assert.deepEqual(result, {
    runId: "123",
    sourceBuild: "12.1.71401",
    locale: "zhCN",
    cosKeyManifestSha256: "b".repeat(64),
    tableCounts: {
      game_journal_instances: { referencesReviewed: 1, rowsChanged: 1 },
      game_encounter_sections: { referencesReviewed: 1, rowsChanged: 1 },
      game_spells: { referencesReviewed: 1, rowsChanged: 1 },
      game_spell_variants: { referencesReviewed: 1, rowsChanged: 1 },
    },
    referencesReviewed: 4,
  });
});

test("asset refresh refuses another build and makes no asset writes", async () => {
  const executeCalls = [];
  const tx = {
    $queryRawUnsafe: async () => [{ id: 123n, sourceBuild: "12.1.71401", locale: "zhCN", manifestSha256: "old" }],
    $executeRawUnsafe: async (...args) => executeCalls.push(args),
    gameDataSyncRun: { update: async () => {} },
  };
  const prisma = { $transaction: (callback) => callback(tx) };
  await assert.rejects(
    applyWowDataAssetRefresh(prisma, {
      applyEligible: true,
      clientBuild: "12.1.99999",
      locale: "zhCN",
      manifestSha256: "a".repeat(64),
      cosKeyManifestSha256: "b".repeat(64),
      planSha256: "c".repeat(64),
      rows: { journalInstances: [{ journalInstanceId: 1, backgroundFileId: 100, backgroundAssetKey: "key.png" }] },
    }),
    /does not match current dataset/u,
  );
  assert.equal(executeCalls.length, 0);
});

test("apply target validation accepts only loopback MySQL and an explicit ttz schema", () => {
  assert.deepEqual(validateLocalApplyTarget("mysql://user:secret@127.0.0.1:3306/ttz", "ttz"), {
    host: "127.0.0.1",
    databaseName: "ttz",
  });
  assert.deepEqual(validateLocalApplyTarget("mysql://user:secret@[::1]:3306/ttz", "ttz"), {
    host: "::1",
    databaseName: "ttz",
  });
  assert.throws(() => validateLocalApplyTarget("mysql://user:secret@example.com:3306/ttz", "ttz"), /non-local/);
  assert.throws(
    () => validateLocalApplyTarget("mysql://user:secret@127.0.0.1:3306/production", "ttz"),
    /expected explicit/,
  );
});

test("upserts the plan and swaps the current-run pointer in one transaction", async () => {
  const executed = [];
  const transactionOptions = [];
  const auditCreate = [];
  const progress = [];
  const stageRows = [];
  let nextStageRowId = 1n;
  const tx = {
    $queryRawUnsafe: async (sql, ...queryValues) => {
      if (sql.includes("FROM raids ORDER BY id LIMIT 1 FOR UPDATE")) return [{ id: 1n }];
      if (sql.includes("@@max_allowed_packet")) return [{ max_packet: 64 * 1024 * 1024 }];
      if (sql.includes("SELECT entity_type, COUNT(*) AS row_count")) {
        return ["journalInstances", "encounters", "spells"].map((entity_type) => ({
          entity_type,
          row_count: stageRows.filter((row) => row.entity_type === entity_type).length,
        }));
      }
      if (sql.includes("entity_key, payload, payload_sha256")) {
        const entityType = queryValues[1];
        const afterId = BigInt(queryValues[2]);
        return stageRows.filter((row) => row.entity_type === entityType && row.id > afterId).slice(0, 250);
      }
      if (sql.includes("COUNT(DISTINCT spell.spell_id)")) return [{ row_count: 1 }];
      return [];
    },
    $executeRawUnsafe: async (sql, ...values) => {
      executed.push({ sql, values });
      if (sql.includes("INSERT INTO game_data_import_staging_rows")) {
        for (let index = 0; index < values.length; index += 5) {
          stageRows.push({
            id: nextStageRowId++,
            run_key: values[index],
            entity_type: values[index + 1],
            entity_key: values[index + 2],
            payload: JSON.parse(values[index + 3]),
            payload_sha256: values[index + 4],
          });
        }
      }
      if (sql.includes("SELECT COUNT(DISTINCT spell.spell_id)")) return [{ row_count: 1 }];
      if (sql.includes("DELETE FROM game_data_import_staging_rows")) stageRows.length = 0;
      return 1;
    },
    gameDataSyncRun: {
      findFirst: async () => ({
        id: 5n,
        manifestSha256: "old-manifest-hash",
        summary: {},
      }),
      updateMany: async () => ({ count: 1 }),
      create: async (args) => {
        auditCreate.push(args.data);
        return { id: 9n, sourceBuild: "12.0.1.12345", locale: "zhCN", finishedAt: new Date() };
      },
    },
    gameVersionState: { findUnique: async () => ({ currentPatchId: 4n }) },
  };
  const prisma = {
    $connect: async () => {},
    $disconnect: async () => {},
    $transaction: async (callback, options) => {
      transactionOptions.push(options);
      return callback(tx);
    },
  };
  const importPlan = {
    applyEligible: true,
    planSha256: "a".repeat(64),
    importRowsSha256: "d".repeat(64),
    maxStagedPayloadBytes: 1024,
    manifestSha256: "b".repeat(64),
    clientBuild: "12.0.1.12345",
    locale: "zhCN",
    rowCounts: {
      journalInstances: 2,
      encounters: 2,
      spells: 1,
      spellVariants: 0,
    },
    warnings: [],
    rows: {
      journalInstances: [
        {
          journalInstanceId: 1,
          mapId: 2,
          name: "团队副本",
          description: null,
          backgroundFileId: null,
          backgroundAssetKey: null,
          sourceBuild: "12.0.1.12345",
          locale: "zhCN",
        },
        {
          journalInstanceId: 2,
          mapId: 3,
          name: "Other instance in the full Blizzard export",
          description: null,
          backgroundFileId: null,
          backgroundAssetKey: null,
          sourceBuild: "12.0.1.12345",
          locale: "zhCN",
        },
      ],
      creatureModels: [],
      spells: [
        {
          spellId: 555,
          name: "数据库中已人工分类的玩家技能",
          nameSubtext: null,
          description: "official description",
          auraDescription: null,
          spellIconFileDataId: 123,
          iconAssetKey: null,
          sourceBuild: "12.0.1.12345",
          locale: "zhCN",
          isSearchable: true,
          sourceType: "UNCLASSIFIED",
          isActive: true,
        },
      ],
      spellVariants: [],
      encounters: [
        {
          journalEncounterId: 10,
          journalInstanceId: 1,
          dungeonEncounterId: 900,
          name: "首领",
          description: null,
          orderIndex: 1,
          firstSectionId: null,
          difficultyMask: "-1",
          sourceBuild: "12.0.1.12345",
          locale: "zhCN",
        },
        {
          journalEncounterId: 11,
          journalInstanceId: 2,
          dungeonEncounterId: 901,
          name: "Other exported encounter",
          description: null,
          orderIndex: 1,
          firstSectionId: null,
          difficultyMask: null,
          sourceBuild: "12.0.1.12345",
          locale: "zhCN",
        },
      ],
      encounterCreatures: [],
      encounterSections: [],
    },
  };

  const result = await applyWowDataPlan(prisma, importPlan, {
    expectedCurrentRunId: "5",
    expectedCurrentManifestSha256: "old-manifest-hash",
    recomputedRowsSha256: importPlan.importRowsSha256,
    onProgress: (event) => progress.push(event),
  });

  assert.equal(result.runId, "9");
  assert.equal(auditCreate.find((row) => row.status === "APPLIED").gamePatchId, 4n);
  const stagedInsert = executed.find(({ sql }) => /INSERT INTO game_data_import_staging_rows/.test(sql));
  assert.ok(stagedInsert);
  assert.equal(stagedInsert.values[0], importPlan.importRowsSha256);
  assert.equal(stagedInsert.values[1], "journalInstances");
  const canonicalMerge = executed.find(({ sql }) => /INSERT INTO `game_journal_instances`/.test(sql));
  assert.ok(canonicalMerge);
  assert.match(canonicalMerge.sql, /VALUES/);
  const spellUpsert = executed.find(({ sql }) => /INSERT INTO `game_spells`/.test(sql));
  assert.match(spellUpsert.sql, /`source_type` = IF\(`source_type` = 'PLAYER', 'PLAYER', VALUES\(`source_type`\)\)/);
  assert.equal(result.manuallyClassifiedSpellRowsPreserved, 1);
  assert.ok(executed.some(({ sql }) => /DELETE dest FROM `game_journal_instances`/.test(sql)));
  assert.ok(executed.some(({ sql }) => /DELETE FROM game_data_import_staging_rows/.test(sql)));
  assert.equal(auditCreate[0].status, "APPLIED");
  assert.equal(auditCreate[0].currentDatasetSlot, 1);
  assert.equal(auditCreate[0].summary.previousCurrentRunRetainedAsHistory, 1);
  assert.equal(transactionOptions[0].isolationLevel, "Serializable");
  const spellProgress = progress.filter(({ entityType }) => entityType === "spells");
  assert.deepEqual(spellProgress.slice(0, 6), [
    { phase: "暂存", entityType: "spells", completed: 0, total: 1 },
    { phase: "暂存", entityType: "spells", completed: 1, total: 1 },
    { phase: "校验暂存", entityType: "spells", completed: 0, total: 1 },
    { phase: "校验暂存", entityType: "spells", completed: 1, total: 1 },
    { phase: "写入", entityType: "spells", completed: 0, total: 1 },
    { phase: "写入", entityType: "spells", completed: 1, total: 1 },
  ]);
  assert.deepEqual(spellProgress.at(-1), { phase: "核对完成", entityType: "spells", deleted: 1 });
});

test("pruning probes the full stage key for both single and composite IDs", () => {
  const scope = { clientBuild: "12.1.71401", locale: "zhCN" };
  const spells = buildStalePruneQuery("spells", "run", scope);
  assert.deepEqual(spells.values, ["run", "spells", scope.clientBuild, scope.locale]);
  assert.match(
    spells.sql,
    /stage.run_key = \? AND stage.entity_type = \? AND stage.entity_key = CONCAT\('\[', JSON_QUOTE\(CAST\(dest\.`spell_id` AS CHAR CHARACTER SET utf8mb4\)\), '\]'\)/,
  );
  assert.match(spells.sql, /dest\.`spell_id` IS NOT NULL AND stage\.id IS NULL/);
  assert.doesNotMatch(spells.sql, /JSON_EXTRACT\(stage\.entity_key|INNER JOIN game_spells/);

  const variants = buildStalePruneQuery("spellVariants", "run", scope);
  assert.deepEqual(variants.values, ["run", "spellVariants", scope.clientBuild]);
  assert.match(variants.sql, /dest\.`spell_id` AS CHAR[^)]*\)\), ',', JSON_QUOTE\(CAST\(dest\.`difficulty_id` AS CHAR/);
  assert.match(variants.sql, /AND NOT \(EXISTS \(SELECT 1 FROM game_spells AS preserved_spell/);
});

test("pruning skips records that carry user-authored content or are still referenced", () => {
  const scope = { clientBuild: "12.1.71401", locale: "zhCN" };
  const query = (entity) => buildStalePruneQuery(entity, "run", scope).sql;
  assert.match(query("encounterCreatures"), /AND NOT \(dest\.`gif_asset_key` IS NOT NULL\)/);
  assert.match(query("creatureModels"), /AND NOT \(EXISTS \(SELECT 1 FROM game_encounter_creatures/);
  assert.match(query("encounterSections"), /AND NOT \(EXISTS \(SELECT 1 FROM boss_strategy_items/);
  assert.match(
    query("encounters"),
    /AND NOT \(EXISTS \(SELECT 1 FROM bosses AS preserved_boss[\s\S]* OR EXISTS \(SELECT 1 FROM game_encounter_creatures/,
  );
  assert.match(
    query("journalInstances"),
    /AND NOT \(EXISTS \(SELECT 1 FROM raids AS preserved_raid[\s\S]* OR EXISTS \(SELECT 1 FROM game_encounters AS preserved_encounter INNER JOIN game_encounter_creatures/,
  );
});

test("rolls back and writes a FAILED audit row when MySQL cannot accept the staged payload", async () => {
  const appliedRows = [];
  const failedRuns = [];
  const tx = {
    $queryRawUnsafe: async (sql) => {
      if (sql.includes("FROM raids ORDER BY id LIMIT 1 FOR UPDATE")) return [{ id: 1n }];
      if (sql.includes("@@max_allowed_packet")) return [{ max_packet: 1024 }];
      return [];
    },
    $executeRawUnsafe: async (sql) => appliedRows.push(sql),
    gameDataSyncRun: { findFirst: async () => null },
  };
  const prisma = {
    $connect: async () => {},
    $disconnect: async () => {},
    $transaction: async (callback) => callback(tx),
    gameDataSyncRun: {
      create: async ({ data }) => {
        failedRuns.push(data);
      },
    },
  };
  const importPlan = {
    applyEligible: true,
    planSha256: "a".repeat(64),
    importRowsSha256: "d".repeat(64),
    manifestSha256: "b".repeat(64),
    clientBuild: "12.0.1.12345",
    locale: "zhCN",
    maxStagedPayloadBytes: 1024,
    rowCounts: {},
    rows: {
      journalInstances: [],
      creatureModels: [],
      spells: [],
      spellVariants: [],
      encounters: [],
      encounterCreatures: [],
      encounterSections: [],
    },
  };

  await assert.rejects(
    applyWowDataPlan(prisma, importPlan, { recomputedRowsSha256: importPlan.importRowsSha256 }),
    /max_allowed_packet/,
  );
  assert.deepEqual(appliedRows, []);
  assert.equal(failedRuns[0].status, "FAILED");
  assert.equal(failedRuns[0].currentDatasetSlot, null);
  assert.equal(failedRuns[0].summary.planSha256, importPlan.planSha256);
});

test("rejects a concurrent current-build change after rollback archive verification", async () => {
  const tx = {
    $queryRawUnsafe: async (sql) => (sql.includes("FROM raids ORDER BY id LIMIT 1 FOR UPDATE") ? [{ id: 1n }] : []),
    gameDataSyncRun: { findFirst: async () => ({ id: 8n, manifestSha256: "changed", summary: {} }) },
  };
  const failedRuns = [];
  const prisma = {
    $connect: async () => {},
    $disconnect: async () => {},
    $transaction: async (callback) => callback(tx),
    gameDataSyncRun: { create: async ({ data }) => failedRuns.push(data) },
  };
  const importPlan = {
    applyEligible: true,
    planSha256: "a".repeat(64),
    importRowsSha256: "d".repeat(64),
    manifestSha256: "b".repeat(64),
    clientBuild: "12.0.1.12345",
    locale: "zhCN",
    rowCounts: {},
    rows: {},
  };
  await assert.rejects(
    applyWowDataPlan(prisma, importPlan, {
      expectedCurrentRunId: "previous-run-id",
      expectedCurrentManifestSha256: "previously-verified",
      recomputedRowsSha256: importPlan.importRowsSha256,
    }),
    /current dataset changed/,
  );
  assert.equal(failedRuns[0].status, "FAILED");
  assert.equal(failedRuns[0].summary.phase, "ATOMIC_APPLY_ROLLED_BACK");
});

test("allows the same source manifest when the reviewed import projection changed", async () => {
  const importPlan = {
    applyEligible: true,
    planSha256: "a".repeat(64),
    importRowsSha256: "d".repeat(64),
    manifestSha256: "b".repeat(64),
    clientBuild: "12.0.1.12345",
    locale: "zhCN",
    rowCounts: {},
    rows: {},
    maxStagedPayloadBytes: 0,
  };
  const tx = {
    $queryRawUnsafe: async (sql) => {
      if (sql.includes("FROM raids ORDER BY id LIMIT 1 FOR UPDATE")) return [{ id: 1n }];
      if (sql.includes("@@max_allowed_packet")) return [{ max_packet: 1024 }];
      return [];
    },
    $executeRawUnsafe: async () => 0,
    gameDataSyncRun: {
      findFirst: async () => ({
        id: 7n,
        manifestSha256: importPlan.manifestSha256,
        summary: { importRowsSha256: "previous-projection" },
      }),
    },
  };
  const failedRuns = [];
  const prisma = {
    $transaction: async (callback) => callback(tx),
    gameDataSyncRun: { create: async ({ data }) => failedRuns.push(data) },
  };

  await assert.rejects(
    applyWowDataPlan(prisma, importPlan, {
      expectedCurrentRunId: "7",
      expectedCurrentManifestSha256: importPlan.manifestSha256,
      recomputedRowsSha256: importPlan.importRowsSha256,
    }),
    /max_allowed_packet/,
  );
  assert.equal(failedRuns[0].status, "FAILED");
  assert.doesNotMatch(failedRuns[0].errorMessage, /already the current applied dataset/);
});

test("manual PLAYER spell classification and searchable/active flags survive Blizzard upsert", async () => {
  const statements = [];
  const tx = {
    $executeRawUnsafe: async (sql) => {
      statements.push(sql);
      return 1;
    },
  };
  await upsertRows(
    tx,
    {
      table: "game_spells",
      columns: [
        "spell_id",
        "name",
        "source_type",
        "class_id",
        "spec_id",
        "is_searchable",
        "icon",
        "data_source",
        "is_active",
      ],
      keys: ["spell_id"],
      preserveOnUpdate: ["source_type", "class_id", "spec_id", "is_searchable", "icon", "data_source", "is_active"],
    },
    [
      {
        spellId: 123,
        name: "官方技能名",
        sourceType: "UNCLASSIFIED",
        classId: null,
        specId: null,
        isSearchable: true,
        icon: null,
        dataSource: null,
        isActive: true,
      },
    ],
  );
  assert.match(statements[0], /`source_type` = IF\(`source_type` = 'PLAYER', 'PLAYER', VALUES\(`source_type`\)\)/);
  assert.match(
    statements[0],
    /`is_searchable` = IF\(`source_type` = 'PLAYER', `is_searchable`, VALUES\(`is_searchable`\)\)/,
  );
  assert.match(statements[0], /`is_active` = `is_active`/);
  assert.match(statements[0], /`class_id` = IF\(`source_type` = 'PLAYER', `class_id`, VALUES\(`class_id`\)\)/);
  assert.match(statements[0], /`spec_id` = IF\(`source_type` = 'PLAYER', `spec_id`, VALUES\(`spec_id`\)\)/);
  assert.doesNotMatch(statements[0], /`icon` = VALUES|`data_source` = VALUES/);
});

test("staged relationship check rejects rows that reference a missing encounter", async () => {
  await assert.rejects(
    validateStagedRelationships({
      rows: {
        journalInstances: [],
        encounters: [],
        encounterCreatures: [{ journalEncounterId: 999 }],
        creatureModels: [],
        encounterSections: [],
        spellVariants: [],
        spells: [],
      },
    }),
    /Staged relationship validation failed: creature_encounter/,
  );
});
