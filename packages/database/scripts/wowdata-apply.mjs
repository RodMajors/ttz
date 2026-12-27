import { createHash } from "node:crypto";

const insertDefinitions = {
  journalInstances: {
    table: "game_journal_instances",
    columns: [
      "journal_instance_id",
      "map_id",
      "name",
      "description",
      "background_file_id",
      "background_asset_key",
      "source_build",
      "locale",
    ],
    keys: ["journal_instance_id"],
    pruneScope: { buildScoped: true, localeScoped: true },
    pruneExclude:
      "EXISTS (SELECT 1 FROM raids AS preserved_raid WHERE preserved_raid.journal_instance_id = dest.`journal_instance_id`) OR EXISTS (SELECT 1 FROM game_encounters AS preserved_encounter INNER JOIN bosses AS preserved_boss ON preserved_boss.journal_encounter_id = preserved_encounter.journal_encounter_id WHERE preserved_encounter.journal_instance_id = dest.`journal_instance_id`) OR EXISTS (SELECT 1 FROM game_encounters AS preserved_encounter INNER JOIN game_encounter_sections AS preserved_section ON preserved_section.journal_encounter_id = preserved_encounter.journal_encounter_id INNER JOIN boss_strategy_items AS preserved_item ON preserved_item.encounter_section_id = preserved_section.journal_encounter_section_id WHERE preserved_encounter.journal_instance_id = dest.`journal_instance_id`) OR EXISTS (SELECT 1 FROM game_encounters AS preserved_encounter INNER JOIN game_encounter_creatures AS preserved_creature ON preserved_creature.journal_encounter_id = preserved_encounter.journal_encounter_id WHERE preserved_encounter.journal_instance_id = dest.`journal_instance_id` AND preserved_creature.gif_asset_key IS NOT NULL) OR EXISTS (SELECT 1 FROM game_encounters AS preserved_encounter INNER JOIN game_encounter_sections AS preserved_section ON preserved_section.journal_encounter_id = preserved_encounter.journal_encounter_id WHERE preserved_encounter.journal_instance_id = dest.`journal_instance_id` AND preserved_section.source_type = 1 AND preserved_section.gif_asset_key IS NOT NULL)",
  },
  encounters: {
    table: "game_encounters",
    columns: [
      "journal_encounter_id",
      "journal_instance_id",
      "dungeon_encounter_id",
      "name",
      "description",
      "order_index",
      "first_section_id",
      "difficulty_mask",
      "source_build",
      "locale",
    ],
    keys: ["journal_encounter_id"],
    pruneScope: { buildScoped: true, localeScoped: true },
    pruneExclude:
      "EXISTS (SELECT 1 FROM bosses AS preserved_boss WHERE preserved_boss.journal_encounter_id = dest.`journal_encounter_id`) OR EXISTS (SELECT 1 FROM game_encounter_sections AS preserved_section INNER JOIN boss_strategy_items AS preserved_item ON preserved_item.encounter_section_id = preserved_section.journal_encounter_section_id WHERE preserved_section.journal_encounter_id = dest.`journal_encounter_id`) OR EXISTS (SELECT 1 FROM game_encounter_creatures AS preserved_creature WHERE preserved_creature.journal_encounter_id = dest.`journal_encounter_id` AND preserved_creature.gif_asset_key IS NOT NULL) OR EXISTS (SELECT 1 FROM game_encounter_sections AS preserved_section WHERE preserved_section.journal_encounter_id = dest.`journal_encounter_id` AND preserved_section.source_type = 1 AND preserved_section.gif_asset_key IS NOT NULL)",
  },
  creatureModels: {
    table: "game_creature_models",
    columns: ["model_id", "model_file_data_id", "model_scale", "collision_width", "collision_height", "source_build"],
    keys: ["model_id"],
    pruneScope: { buildScoped: true },
    pruneExclude:
      "EXISTS (SELECT 1 FROM game_encounter_creatures AS preserved_creature WHERE preserved_creature.model_id = dest.`model_id`) OR EXISTS (SELECT 1 FROM game_encounter_sections AS preserved_section WHERE preserved_section.model_id = dest.`model_id`)",
  },
  spells: {
    table: "game_spells",
    columns: [
      "spell_id",
      "name",
      "name_subtext",
      "description",
      "aura_description",
      "spell_icon_file_data_id",
      "icon_asset_key",
      "source_build",
      "locale",
      "is_searchable",
      "source_type",
      "class_id",
      "spec_id",
      "icon",
      "data_source",
      "is_active",
    ],
    keys: ["spell_id"],
    preserveOnUpdate: ["source_type", "class_id", "spec_id", "is_searchable", "icon", "data_source", "is_active"],
    pruneScope: { buildScoped: true, localeScoped: true },
    pruneExclude:
      "dest.`source_type` = 'PLAYER' OR EXISTS (SELECT 1 FROM boss_strategy_items AS preserved_item WHERE preserved_item.player_spell_id = dest.`spell_id`) OR EXISTS (SELECT 1 FROM game_encounter_sections AS preserved_section WHERE preserved_section.spell_id = dest.`spell_id`)",
  },
  spellVariants: {
    table: "game_spell_variants",
    columns: ["spell_id", "difficulty_id", "spell_icon_file_data_id", "icon_asset_key", "source_build"],
    keys: ["spell_id", "difficulty_id"],
    pruneScope: { buildScoped: true },
    pruneExclude:
      "EXISTS (SELECT 1 FROM game_spells AS preserved_spell WHERE preserved_spell.spell_id = dest.`spell_id` AND preserved_spell.source_type = 'PLAYER')",
  },
  encounterCreatures: {
    table: "game_encounter_creatures",
    columns: [
      "journal_encounter_creature_id",
      "journal_encounter_id",
      "name",
      "description",
      "order_index",
      "creature_display_info_id",
      "model_id",
      "ui_model_scene_id",
      "gif_asset_key",
      "source_build",
      "locale",
    ],
    keys: ["journal_encounter_creature_id"],
    preserveOnUpdate: ["gif_asset_key"],
    pruneScope: { buildScoped: true, localeScoped: true },
    pruneExclude: "dest.`gif_asset_key` IS NOT NULL",
  },
  encounterSections: {
    table: "game_encounter_sections",
    columns: [
      "journal_encounter_section_id",
      "journal_encounter_id",
      "parent_section_id",
      "first_child_section_id",
      "next_sibling_section_id",
      "order_index",
      "source_type",
      "title",
      "body_text",
      "icon_creature_display_info_id",
      "model_id",
      "ui_model_scene_id",
      "spell_id",
      "icon_file_data_id",
      "icon_asset_key",
      "gif_asset_key",
      "difficulty_mask",
      "source_build",
      "locale",
    ],
    keys: ["journal_encounter_section_id"],
    preserveOnUpdate: ["gif_asset_key"],
    pruneScope: { buildScoped: true, localeScoped: true },
    pruneExclude:
      "EXISTS (SELECT 1 FROM boss_strategy_items AS preserved_item WHERE preserved_item.encounter_section_id = dest.`journal_encounter_section_id`) OR dest.`gif_asset_key` IS NOT NULL",
  },
};

/** Apply a previously reviewed full-bundle projection inside one InnoDB transaction. */
export async function applyWowDataPlan(
  prisma,
  plan,
  {
    expectedCurrentRunId = null,
    expectedCurrentManifestSha256 = null,
    recomputedRowsSha256 = null,
    onProgress = () => {},
  } = {},
) {
  if (!plan?.applyEligible) throw new Error("Import plan is not eligible for apply");
  if (!/^[a-f0-9]{64}$/i.test(plan.importRowsSha256 ?? "")) {
    throw new Error("The reviewed plan is missing a valid importRowsSha256");
  }
  if (recomputedRowsSha256 != null && plan.importRowsSha256 !== recomputedRowsSha256) {
    throw new Error("The rebuilt row projection does not match the reviewed plan importRowsSha256");
  }
  const startPhase = (phase) => onProgress({ phase });
  const startEntity = (phase, entityType, total) => {
    let lastUpdate = Date.now();
    onProgress({ phase, entityType, completed: 0, total });
    return (completed) => {
      if (completed < total && Date.now() - lastUpdate < 5_000) return;
      lastUpdate = Date.now();
      onProgress({ phase, entityType, completed, total });
    };
  };
  try {
    try {
      return await prisma.$transaction(
        async (tx) => {
          startPhase("等待导入锁并检查数据库");
          const lockRows = await tx.$queryRawUnsafe("SELECT id FROM raids ORDER BY id LIMIT 1 FOR UPDATE");
          if (!lockRows.length)
            throw new Error("Cannot acquire the global importer row lock because no raid row exists");
          const currentRun = await tx.gameDataSyncRun.findFirst({
            where: { currentDatasetSlot: 1, isCurrent: true },
            select: { id: true, manifestSha256: true, summary: true },
          });
          if (
            currentRun?.manifestSha256 === plan.manifestSha256 &&
            currentRun.summary?.importRowsSha256 === plan.importRowsSha256
          ) {
            throw new Error("This manifest and import projection are already the current applied dataset");
          }
          if (
            (currentRun?.id.toString() ?? null) !== expectedCurrentRunId ||
            (currentRun?.manifestSha256 ?? null) !== expectedCurrentManifestSha256
          ) {
            throw new Error(
              "The current dataset changed after its rollback bundle was verified; rerun the reviewed plan",
            );
          }

          const packetRows = await tx.$queryRawUnsafe("SELECT @@max_allowed_packet AS max_packet");
          const maxPacket = Number(packetRows[0]?.max_packet ?? packetRows[0]?.maxPacket ?? 0);
          const requiredPacket = Math.max(4 * 1024 * 1024, plan.maxStagedPayloadBytes * 2 + 65_536);
          if (!maxPacket || requiredPacket > maxPacket) {
            throw new Error(
              `Batch/staged JSON packet requirement (${requiredPacket} bytes) exceeds this MySQL max_allowed_packet (${maxPacket}); raise the server limit or split oversized source text`,
            );
          }

          startPhase("清理旧暂存记录");
          const stageRunKey = plan.importRowsSha256;
          const clearedOrphanStageRows = Number(
            await tx.$executeRawUnsafe("DELETE FROM game_data_import_staging_rows WHERE run_key <> ?", stageRunKey),
          );
          const tableCounts = {};
          await tx.$executeRawUnsafe("DELETE FROM game_data_import_staging_rows WHERE run_key = ?", stageRunKey);
          for (const [entityType, entityRows] of Object.entries(plan.rows)) {
            const definition = insertDefinitions[entityType];
            if (!definition) throw new Error(`Import plan contains an unsupported entity type: ${entityType}`);
            tableCounts[entityType] = entityRows.length;
            if (entityRows.length) {
              const progress = startEntity("暂存", entityType, entityRows.length);
              await writeStageRows(tx, stageRunKey, entityType, definition, entityRows, progress);
            }
          }
          await verifyStageRows(tx, stageRunKey, plan, startEntity);
          startPhase("校验资料关联");
          await validateStagedRelationships(plan);
          const manuallyClassifiedSpellRowsPreserved = await countManualPlayerSpellCollisions(tx, stageRunKey);

          for (const entityType of [
            "journalInstances",
            "creatureModels",
            "spells",
            "spellVariants",
            "encounters",
            "encounterCreatures",
            "encounterSections",
          ]) {
            const rows = plan.rows[entityType] ?? [];
            if (rows.length) {
              const progress = startEntity("写入", entityType, rows.length);
              await upsertRows(tx, insertDefinitions[entityType], rows, progress);
            }
          }
          const prunedRows = {};
          for (const entityType of [
            "encounterCreatures",
            "creatureModels",
            "encounterSections",
            "encounters",
            "journalInstances",
            "spells",
            "spellVariants",
          ]) {
            onProgress({ phase: "核对过期记录", entityType });
            const { sql, values } = buildStalePruneQuery(entityType, stageRunKey, plan);
            prunedRows[entityType] = Number(await tx.$executeRawUnsafe(sql, ...values));
            onProgress({ phase: "核对完成", entityType, deleted: prunedRows[entityType] });
          }

          startPhase("更新当前版本并清理暂存，随后提交事务");
          const cleared = await tx.gameDataSyncRun.updateMany({
            where: { currentDatasetSlot: 1, isCurrent: true },
            data: { currentDatasetSlot: null, isCurrent: false },
          });
          const versionState = await tx.gameVersionState.findUnique({
            where: { id: 1 },
            select: { currentPatchId: true },
          });
          const run = await tx.gameDataSyncRun.create({
            data: {
              sourceBuild: plan.clientBuild,
              gamePatchId: versionState?.currentPatchId ?? null,
              locale: plan.locale,
              manifestSha256: plan.manifestSha256,
              status: "APPLIED",
              isCurrent: true,
              currentDatasetSlot: 1,
              finishedAt: new Date(),
              summary: {
                planSha256: plan.planSha256,
                importRowsSha256: plan.importRowsSha256,
                cosKeyManifestSha256: plan.cosKeyManifestSha256 ?? null,
                rowCounts: plan.rowCounts,
                tableCounts,
                prunedRows,
                manuallyClassifiedSpellRowsPreserved,
                sourceCounts: plan.sourceCounts,
                clearedOrphanStageRows,
                warnings: plan.warnings,
                staging: "PERSISTENT_RUN_KEYED_STAGE_ROWS_VALIDATED_BEFORE_CANONICAL_MERGE",
                previousCurrentRunRetainedAsHistory: cleared.count,
                rollback: "Reapply the archived source bundle whose manifest hash matches the prior run.",
              },
            },
            select: { id: true, sourceBuild: true, locale: true, finishedAt: true },
          });
          await tx.$executeRawUnsafe("DELETE FROM game_data_import_staging_rows WHERE run_key = ?", stageRunKey);
          return {
            runId: run.id.toString(),
            sourceBuild: run.sourceBuild,
            locale: run.locale,
            tableCounts,
            prunedRows,
            manuallyClassifiedSpellRowsPreserved,
            clearedOrphanStageRows,
          };
        },
        { isolationLevel: "Serializable", maxWait: 30_000, timeout: 3_600_000 },
      );
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 4_000);
      try {
        await prisma.gameDataSyncRun.create({
          data: {
            sourceBuild: plan.clientBuild,
            locale: plan.locale,
            manifestSha256: plan.manifestSha256,
            status: "FAILED",
            isCurrent: false,
            currentDatasetSlot: null,
            finishedAt: new Date(),
            errorMessage: message,
            summary: {
              planSha256: plan.planSha256,
              importRowsSha256: plan.importRowsSha256,
              cosKeyManifestSha256: plan.cosKeyManifestSha256 ?? null,
              rowCounts: plan.rowCounts,
              sourceCounts: plan.sourceCounts,
              phase: "ATOMIC_APPLY_ROLLED_BACK",
            },
          },
        });
      } catch {
        // The transaction already rolled back; never mask its original error if audit persistence also fails.
      }
      throw error;
    }
  } finally {
    // The CLI owns the PrismaClient lifecycle.
  }
}

export function validateLocalApplyTarget(databaseUrl, expectedDatabase) {
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  const parsed = new URL(databaseUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error("Refusing non-local database host; this development importer only permits loopback MySQL");
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!expectedDatabase || databaseName !== expectedDatabase) {
    throw new Error(
      `Connected database is '${databaseName}', expected explicit --expected-database '${expectedDatabase ?? ""}'`,
    );
  }
  return { host, databaseName };
}

const assetRefreshDefinitions = [
  {
    entityType: "journalInstances",
    table: "game_journal_instances",
    keyFields: [
      { column: "journal_instance_id", field: "journalInstanceId" },
      { column: "background_file_id", field: "backgroundFileId" },
    ],
    assetColumn: "background_asset_key",
    rowsField: "journalInstances",
    localeScoped: true,
  },
  {
    entityType: "encounterSections",
    table: "game_encounter_sections",
    keyFields: [
      { column: "journal_encounter_section_id", field: "journalEncounterSectionId" },
      { column: "icon_file_data_id", field: "iconFileDataId" },
    ],
    assetColumn: "icon_asset_key",
    rowsField: "encounterSections",
    localeScoped: true,
  },
  {
    entityType: "spells",
    table: "game_spells",
    keyFields: [
      { column: "spell_id", field: "spellId" },
      { column: "spell_icon_file_data_id", field: "spellIconFileDataId" },
    ],
    assetColumn: "icon_asset_key",
    rowsField: "spells",
    localeScoped: true,
  },
  {
    entityType: "spellVariants",
    table: "game_spell_variants",
    keyFields: [
      { column: "spell_id", field: "spellId" },
      { column: "difficulty_id", field: "difficultyId" },
      { column: "spell_icon_file_data_id", field: "spellIconFileDataId" },
    ],
    assetColumn: "icon_asset_key",
    rowsField: "spellVariants",
    localeScoped: false,
  },
];

/** Re-key only current dataset image references from a reviewed COS inventory without replacing game data. */
export async function applyWowDataAssetRefresh(prisma, plan, { onProgress = () => {} } = {}) {
  if (!plan?.applyEligible) throw new Error("Asset refresh plan is not eligible for apply");
  if (!/^[a-f0-9]{64}$/i.test(plan.cosKeyManifestSha256 ?? "")) {
    throw new Error("Asset refresh plan is missing a valid COS key manifest SHA-256");
  }
  const prepared = assetRefreshDefinitions.map((definition) => ({
    definition,
    rows: (plan.rows[definition.rowsField] ?? []).filter((row) =>
      definition.keyFields.every((field) => row[field.field] != null),
    ),
  }));
  const total = prepared.reduce((count, entry) => count + entry.rows.length, 0);
  if (total === 0) throw new Error("Asset refresh plan contains no FileDataID-backed image references");

  return prisma.$transaction(
    async (tx) => {
      const currentRows = await tx.$queryRawUnsafe(
        "SELECT id AS id, source_build AS sourceBuild, locale AS locale, manifest_sha256 AS manifestSha256, summary AS summary FROM game_data_sync_runs WHERE current_dataset_slot = 1 AND is_current = 1 AND status = 'APPLIED' FOR UPDATE",
      );
      const current = currentRows[0];
      if (!current) throw new Error("Asset refresh requires an applied current game-data dataset");
      if (current.sourceBuild !== plan.clientBuild || current.locale !== plan.locale) {
        throw new Error(
          `Asset refresh build/locale ${plan.clientBuild}/${plan.locale} does not match current dataset ${current.sourceBuild}/${current.locale}`,
        );
      }
      if (current.manifestSha256 !== plan.manifestSha256) {
        throw new Error("Asset refresh source bundle does not match the manifest used by the current dataset");
      }

      const tableCounts = {};
      for (const { definition, rows } of prepared) {
        let changed = 0;
        for (let offset = 0; offset < rows.length; offset += 200) {
          const batch = rows.slice(offset, offset + 200);
          const dataColumns = [...definition.keyFields.map((field) => field.column), definition.assetColumn];
          const selectRows = batch
            .map(() => `SELECT ${dataColumns.map((column) => `? AS \`${column}\``).join(", ")}`)
            .join(" UNION ALL ");
          const joinCondition = definition.keyFields
            .map((field) => `dest.\`${field.column}\` = source.\`${field.column}\``)
            .join(" AND ");
          const sql = [
            `UPDATE \`${definition.table}\` AS dest`,
            `INNER JOIN (${selectRows}) AS source ON ${joinCondition}`,
            `SET dest.\`${definition.assetColumn}\` = source.\`${definition.assetColumn}\``,
            "WHERE dest.`source_build` = ?",
            ...(definition.localeScoped ? ["AND dest.`locale` = ?"] : []),
          ].join(" ");
          const values = batch.flatMap((row) => [
            ...definition.keyFields.map((field) => row[field.field]),
            row[definition.rowsField === "journalInstances" ? "backgroundAssetKey" : "iconAssetKey"],
          ]);
          values.push(plan.clientBuild);
          if (definition.localeScoped) values.push(plan.locale);
          changed += Number(await tx.$executeRawUnsafe(sql, ...values));
          onProgress({
            entityType: definition.entityType,
            completed: Math.min(offset + batch.length, rows.length),
            total: rows.length,
          });
        }
        tableCounts[definition.table] = { referencesReviewed: rows.length, rowsChanged: changed };
      }

      const summary =
        current.summary && typeof current.summary === "object" && !Array.isArray(current.summary)
          ? current.summary
          : {};
      await tx.gameDataSyncRun.update({
        where: { id: BigInt(current.id) },
        data: {
          summary: {
            ...summary,
            lastAssetKeyRefresh: {
              planSha256: plan.planSha256,
              cosKeyManifestSha256: plan.cosKeyManifestSha256,
              refreshedAt: new Date().toISOString(),
              tableCounts,
            },
          },
        },
      });

      return {
        runId: String(current.id),
        sourceBuild: current.sourceBuild,
        locale: current.locale,
        cosKeyManifestSha256: plan.cosKeyManifestSha256,
        tableCounts,
        referencesReviewed: total,
      };
    },
    { isolationLevel: "Serializable", maxWait: 30_000, timeout: 600_000 },
  );
}

export function assertApplyConfirmation(
  plan,
  {
    apply,
    reconcileFullBuild,
    assetRefreshOnly = false,
    confirmPlanSha256,
    expectedDatabase,
    reviewedPlanSha256 = plan.planSha256,
  },
) {
  if (!apply) throw new Error("Database writes require the explicit --apply flag");
  if (!assetRefreshOnly && !reconcileFullBuild) {
    throw new Error("Database writes require explicit --reconcile-full-build confirmation");
  }
  if (!expectedDatabase) throw new Error("Database writes require explicit --expected-database ttz");
  if (expectedDatabase !== "ttz") throw new Error("This importer only accepts --expected-database ttz");
  if (!/^[a-f0-9]{64}$/i.test(confirmPlanSha256 ?? "") || confirmPlanSha256.toLowerCase() !== reviewedPlanSha256) {
    throw new Error("--confirm-plan-sha256 must exactly match the reviewed plan file fingerprint");
  }
  if (!plan.applyEligible) throw new Error("Import plan is blocked and cannot be applied");
}

async function countManualPlayerSpellCollisions(tx, runKey) {
  const rows = await tx.$queryRawUnsafe(
    "SELECT COUNT(DISTINCT spell.spell_id) AS row_count FROM game_spells AS spell INNER JOIN game_data_import_staging_rows AS staged ON spell.spell_id = CAST(JSON_UNQUOTE(JSON_EXTRACT(staged.payload, '$.spellId')) AS UNSIGNED) WHERE staged.run_key = ? AND staged.entity_type = 'spells' AND spell.source_type = 'PLAYER'",
    runKey,
  );
  return Number(rows[0]?.row_count ?? rows[0]?.rowCount ?? 0);
}

export async function upsertRows(tx, definition, rows, onBatch = () => {}) {
  if (!rows.length) return 0;
  const updateColumns = definition.columns.filter(
    (column) => !definition.keys.includes(column) && !definition.preserveOnUpdate?.includes(column),
  );
  let written = 0;
  for (const batch of chunkRows(rows, 350, 3 * 1024 * 1024)) {
    const rowPlaceholders = `(${definition.columns.map(() => "?").join(",")})`;
    const values = batch.flatMap((row) => definition.columns.map((column) => row[toCamel(column)] ?? null));
    const updates = updateColumns.map((column) => {
      if (definition.table === "game_spells" && column === "name") {
        return "`name` = IF(`source_type` = 'PLAYER' AND VALUES(`name`) = '', `name`, VALUES(`name`))";
      }
      return `\`${column}\` = VALUES(\`${column}\`)`;
    });
    if (definition.table === "game_spells") {
      updates.push("`source_type` = IF(`source_type` = 'PLAYER', 'PLAYER', VALUES(`source_type`))");
      updates.push("`is_searchable` = IF(`source_type` = 'PLAYER', `is_searchable`, VALUES(`is_searchable`))");
      updates.push("`class_id` = IF(`source_type` = 'PLAYER', `class_id`, VALUES(`class_id`))");
      updates.push("`spec_id` = IF(`source_type` = 'PLAYER', `spec_id`, VALUES(`spec_id`))");
      updates.push("`is_active` = `is_active`");
      updates.push("`updated_at` = CURRENT_TIMESTAMP(0)");
    }
    const sql = `INSERT INTO \`${definition.table}\` (${definition.columns.map((column) => `\`${column}\``).join(",")}) VALUES ${batch.map(() => rowPlaceholders).join(",")} ON DUPLICATE KEY UPDATE ${updates.join(",")}`;
    await tx.$executeRawUnsafe(sql, ...values);
    written += batch.length;
    onBatch(written);
  }
  return rows.length;
}

async function writeStageRows(tx, runKey, entityType, definition, rows, onBatch) {
  if (!rows.length) return;
  const stageColumns = ["run_key", "entity_type", "entity_key", "payload", "payload_sha256"];
  const rowPlaceholders = `(${stageColumns.map(() => "?").join(",")})`;
  let written = 0;
  for (const batch of chunkRows(rows, 250, 1_500_000)) {
    const values = batch.flatMap((row) => {
      const key = JSON.stringify(definition.keys.map((field) => String(row[toCamel(field)])));
      const payload = stableJson(row);
      return [runKey, entityType, key, payload, sha256(payload)];
    });
    await tx.$executeRawUnsafe(
      `INSERT INTO game_data_import_staging_rows (${stageColumns.map((column) => `\`${column}\``).join(",")}) VALUES ${batch.map(() => rowPlaceholders).join(",")}`,
      ...values,
    );
    written += batch.length;
    onBatch(written);
  }
}

async function verifyStageRows(tx, runKey, plan, startEntity) {
  const stagedCounts = await tx.$queryRawUnsafe(
    "SELECT entity_type, COUNT(*) AS row_count FROM game_data_import_staging_rows WHERE run_key = ? GROUP BY entity_type",
    runKey,
  );
  const actualCounts = new Map(stagedCounts.map((row) => [row.entity_type, Number(row.row_count ?? row.rowCount)]));
  const expectedTypes = new Set();
  for (const [entityType, rows] of Object.entries(plan.rows)) {
    expectedTypes.add(entityType);
    if ((plan.rowCounts[entityType] ?? 0) !== rows.length || (actualCounts.get(entityType) ?? 0) !== rows.length) {
      throw new Error(`Persistent staging row count differs from the reviewed full-bundle plan for ${entityType}`);
    }
    if (!rows.length) continue;
    const progress = startEntity("校验暂存", entityType, rows.length);
    const expected = new Map(
      rows.map((row) => {
        const key = JSON.stringify(insertDefinitions[entityType].keys.map((field) => String(row[toCamel(field)])));
        return [key, sha256(stableJson(row))];
      }),
    );
    if (expected.size !== rows.length) throw new Error(`Staged plan contains duplicate entity keys for ${entityType}`);
    let afterId = 0n;
    let fetchedCount = 0;
    while (true) {
      const stagedRows = await tx.$queryRawUnsafe(
        "SELECT id, entity_key, payload, payload_sha256 FROM game_data_import_staging_rows WHERE run_key = ? AND entity_type = ? AND id > ? ORDER BY id LIMIT 250",
        runKey,
        entityType,
        afterId,
      );
      if (!stagedRows.length) break;
      for (const staged of stagedRows) {
        const entityKey = String(staged.entity_key);
        const expectedHash = expected.get(entityKey);
        if (!expectedHash || staged.payload_sha256 !== expectedHash) {
          throw new Error(`Staged entity key/payload hash differs from reviewed plan for ${entityType}`);
        }
        const storedPayload = typeof staged.payload === "string" ? JSON.parse(staged.payload) : staged.payload;
        if (sha256(stableJson(storedPayload)) !== expectedHash) {
          throw new Error(`Staged JSON payload content differs from reviewed plan for ${entityType}`);
        }
        expected.delete(entityKey);
        afterId = BigInt(staged.id);
        fetchedCount += 1;
      }
      progress(fetchedCount);
    }
    if (fetchedCount !== rows.length) throw new Error(`Staged row fetch count differs from plan for ${entityType}`);
    if (expected.size) throw new Error(`Staging is missing entity rows for ${entityType}`);
  }
  for (const entityType of actualCounts.keys()) {
    if (!expectedTypes.has(entityType)) throw new Error(`Staging contains an unexpected entity type: ${entityType}`);
  }
}

export async function validateStagedRelationships(plan) {
  const checks = [
    ["encounter_instance", "encounters", "journal_instance_id", "journalInstances", "journal_instance_id"],
    ["creature_encounter", "encounterCreatures", "journal_encounter_id", "encounters", "journal_encounter_id"],
    ["creature_model", "encounterCreatures", "model_id", "creatureModels", "model_id"],
    ["section_encounter", "encounterSections", "journal_encounter_id", "encounters", "journal_encounter_id"],
    ["section_model", "encounterSections", "model_id", "creatureModels", "model_id"],
    ["section_spell", "encounterSections", "spell_id", "spells", "spell_id"],
    ["spell_variant_spell", "spellVariants", "spell_id", "spells", "spell_id"],
  ];
  for (const [name, childType, childKey, parentType, parentKey] of checks) {
    const childRows = plan.rows[childType] ?? [];
    const parentRows = new Set((plan.rows[parentType] ?? []).map((row) => String(row[toCamel(parentKey)])));
    if (
      childRows.some((row) => {
        const value = row[toCamel(childKey)];
        return value != null && !parentRows.has(String(value));
      })
    ) {
      throw new Error(`Staged relationship validation failed: ${name}`);
    }
  }
}

/** Match the compact JSON string used by writeStageRows, without evaluating JSON for each staged row. */
export function buildStalePruneQuery(entityType, runKey, plan) {
  const destination = insertDefinitions[entityType];
  const scope = destination.pruneScope;
  const conditions = [];
  const values = [runKey, entityType];
  if (scope.buildScoped && destination.columns.includes("source_build")) {
    conditions.push("dest.`source_build` = ?");
    values.push(plan.clientBuild);
  }
  if (scope.localeScoped && destination.columns.includes("locale")) {
    conditions.push("dest.`locale` = ?");
    values.push(plan.locale);
  }
  if (scope.extraWhere) conditions.push(scope.extraWhere);
  const quotedKeys = destination.keys.map((key) => `JSON_QUOTE(CAST(dest.\`${key}\` AS CHAR CHARACTER SET utf8mb4))`);
  const stageKey = `CONCAT('[', ${quotedKeys.join(", ',', ")}, ']') COLLATE utf8mb4_unicode_ci`;
  const where = [...conditions, ...destination.keys.map((key) => `dest.\`${key}\` IS NOT NULL`), "stage.id IS NULL"];
  if (destination.pruneExclude) where.push(`NOT (${destination.pruneExclude})`);
  const sql = `DELETE dest FROM \`${destination.table}\` AS dest LEFT JOIN game_data_import_staging_rows AS stage ON stage.run_key = ? AND stage.entity_type = ? AND stage.entity_key = ${stageKey} WHERE ${where.join(" AND ")}`;
  return { sql, values };
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function toCamel(value) {
  return value.replace(/_([a-z])/g, (_match, letter) => letter.toUpperCase());
}

function chunkRows(rows, maxRows, maxEstimatedBytes) {
  const chunks = [];
  let current = [];
  let bytes = 0;
  for (const row of rows) {
    const rowBytes = Buffer.byteLength(JSON.stringify(row), "utf8");
    if (current.length && (current.length >= maxRows || bytes + rowBytes > maxEstimatedBytes)) {
      chunks.push(current);
      current = [];
      bytes = 0;
    }
    current.push(row);
    bytes += rowBytes;
  }
  if (current.length) chunks.push(current);
  return chunks;
}
