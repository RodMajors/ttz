import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { auditDataset, parseDelimited, requiredDatasets, sha256 } from "./wowdata-preflight-core.mjs";

const auditRequiredColumns = {
  "journalinstance.csv": ["ButtonFileDataID", "ButtonSmallFileDataID", "LoreFileDataID"],
  "journalencountercreature.csv": ["FileDataID"],
  "creaturedisplayinfo.csv": ["PortraitTextureFileDataID"],
};

test("delimited parser handles BOM, quoted separators, escaped quotes and embedded newlines", () => {
  const parsed = parseDelimited(
    '\uFEFFid;name;note\r\n1;"Boss; Alpha";"first line\nsecond ""quoted"" line"\r\n',
    ";",
    true,
  );
  assert.deepEqual(parsed.headers, ["id", "name", "note"]);
  assert.deepEqual(parsed.rows, [{ id: "1", name: "Boss; Alpha", note: 'first line\nsecond "quoted" line' }]);
});

test("headerless verified-listfile parsing does not consume its first record as a header", () => {
  const parsed = parseDelimited("1;interface/icons/first.blp\n2;interface/icons/second.blp\n", ";", false);
  assert.deepEqual(parsed.rows, [
    ["1", "interface/icons/first.blp"],
    ["2", "interface/icons/second.blp"],
  ]);
});

test("delimited parser rejects malformed quotes and duplicate column headers", () => {
  assert.throws(() => parseDelimited('id,name\n1,"closed"suffix\n', ",", true), /Unexpected character/);
  assert.throws(() => parseDelimited("id,id\n1,2\n", ",", true), /duplicate column/);
});

test("verified listfile preserves shared normalized paths across distinct file IDs", () => {
  const datasets = Object.fromEntries(
    Object.entries(requiredDatasets).map(([name, descriptor]) => [
      name,
      {
        rows: [],
        headers: [...descriptor.columns, ...(auditRequiredColumns[name] ?? [])],
        delimiter: descriptor.delimiter,
        hasHeader: descriptor.header,
      },
    ]),
  );
  datasets["verified-listfile.csv"].rows = [
    ["100", "interface/icons/shared.blp"],
    ["101", "INTERFACE\\ICONS\\SHARED.BLP"],
  ];
  const report = auditDataset({
    manifest: { clientBuild: "12.0.1.12345", locale: "zhCN" },
    datasets,
  });
  assert.equal(report.status, "READY_FOR_APPLY_REVIEW");
  assert.equal(
    report.errors.some((error) => error.includes("duplicate normalized path")),
    false,
  );
  assert.ok(report.warnings.some((warning) => warning.includes("shared by FileDataID 100 and 101")));
});

test("preflight checks required joins and verified ListFile paths without COS manifests", () => {
  const rows = {
    "journalinstance.csv": [
      { ID: "1", Name_lang: "副本", Description_lang: "", MapID: "2", BackgroundFileDataID: "100" },
    ],
    "journalencounter.csv": [
      {
        ID: "10",
        Name_lang: "Boss",
        Description_lang: "",
        JournalInstanceID: "1",
        DungeonEncounterID: "900",
        OrderIndex: "1",
        FirstSectionID: "50",
        DifficultyMask: "3",
      },
    ],
    "journalencountercreature.csv": [
      {
        ID: "20",
        Name_lang: "首领",
        Description_lang: "",
        JournalEncounterID: "10",
        CreatureDisplayInfoID: "30",
        OrderIndex: "1",
        UiModelSceneID: "0",
      },
    ],
    "creaturedisplayinfo.csv": [{ ID: "30", ModelID: "40" }],
    "creaturemodeldata.csv": [
      { ID: "40", FileDataID: "200", ModelScale: "1", CollisionWidth: "1", CollisionHeight: "2" },
    ],
    "journalencountersection.csv": [
      {
        ID: "50",
        Title_lang: "踩踏",
        BodyText_lang: "躲开",
        JournalEncounterID: "10",
        OrderIndex: "1",
        ParentSectionID: "0",
        FirstChildSectionID: "0",
        NextSiblingSectionID: "0",
        Type: "2",
        SpellID: "60",
        IconFileDataID: "101",
        DifficultyMask: "3",
      },
    ],
    "spell.csv": [{ ID: "60", NameSubtext_lang: "", Description_lang: "机制", AuraDescription_lang: "" }],
    "spellname.csv": [{ ID: "60", Name_lang: "重踏" }],
    "spellmisc.csv": [{ ID: "70", SpellID: "60", DifficultyID: "0", SpellIconFileDataID: "102" }],
    "verified-listfile.csv": [
      ["100", "interface/background/raid.blp"],
      ["101", "interface/icons/mechanic.blp"],
      ["102", "interface/icons/spell.blp"],
    ],
  };
  const datasets = Object.fromEntries(
    Object.entries(requiredDatasets).map(([name, descriptor]) => [
      name,
      {
        rows: rows[name],
        headers: [...descriptor.columns, ...(auditRequiredColumns[name] ?? [])],
        ...("journalinstance.csv" === name
          ? { headers: [...descriptor.columns, "ButtonFileDataID", "ButtonSmallFileDataID", "LoreFileDataID"] }
          : "journalencountercreature.csv" === name
            ? { headers: [...descriptor.columns, "FileDataID"] }
            : "creaturedisplayinfo.csv" === name
              ? { headers: [...descriptor.columns, "PortraitTextureFileDataID"] }
              : {}),
        delimiter: descriptor.delimiter,
        hasHeader: descriptor.header,
      },
    ]),
  );
  const manifest = {
    schemaVersion: 1,
    clientBuild: "12.0.1.12345",
    locale: "zhCN",
    exporter: { name: "wow-tools-local", version: "1.0" },
    definitionsRevision: "test-rev",
    files: Object.fromEntries(Object.entries(rows).map(([name, data]) => [name, { rowCount: data.length }])),
  };

  const report = auditDataset({
    manifest,
    datasets,
  });

  assert.equal(report.status, "READY_FOR_APPLY_REVIEW");
  assert.equal(report.counts.encounterCreatures, 1);
  assert.equal(report.counts.resolvedAssetIds, 3);
  assert.equal(report.counts.resolvedAssetIds, 3);
  assert.equal(Object.hasOwn(report, "mappingReview"), false);
  assert.equal(report.applyAllowed, false);
  assert.deepEqual(report.sideEffects, { database: false, cos: false, import: false });
  assert.deepEqual(report.errors, []);
});

test("preflight blocks broken encounter/model/spell joins and never allows apply", () => {
  const datasets = Object.fromEntries(
    Object.entries(requiredDatasets).map(([name, descriptor]) => [
      name,
      {
        rows: [],
        headers: [...descriptor.columns, ...(auditRequiredColumns[name] ?? [])],
        delimiter: descriptor.delimiter,
        hasHeader: descriptor.header,
      },
    ]),
  );
  datasets["journalencounter.csv"].rows = [{ ID: "10", JournalInstanceID: "999", Name_lang: "Boss" }];
  datasets["journalencountercreature.csv"].rows = [
    { ID: "20", JournalEncounterID: "777", CreatureDisplayInfoID: "888" },
  ];
  datasets["creaturedisplayinfo.csv"].rows = [{ ID: "888", ModelID: "999" }];
  datasets["journalencountersection.csv"].rows = [{ ID: "50", JournalEncounterID: "777", SpellID: "123" }];
  datasets["spellmisc.csv"].rows = [{ ID: "70", SpellID: "123", DifficultyID: "0", SpellIconFileDataID: "0" }];
  const report = auditDataset({ manifest: { clientBuild: "12.0.1.12345", locale: "zhCN" }, datasets });
  assert.equal(report.status, "BLOCKED");
  assert.equal(report.applyAllowed, false);
  assert.ok(report.errors.some((error) => error.includes("missing JournalInstance")));
  assert.ok(report.errors.some((error) => error.includes("missing JournalEncounter")));
  assert.ok(report.errors.some((error) => error.includes("missing CreatureModelData")));
  assert.ok(report.errors.some((error) => error.includes("missing Spell")));
});

test("keeps JournalEncounter rows with Blizzard's JournalInstanceID=0 sentinel without fabricating a raid", () => {
  const datasets = Object.fromEntries(
    Object.entries(requiredDatasets).map(([name, descriptor]) => [
      name,
      {
        rows: [],
        headers: [...descriptor.columns, ...(auditRequiredColumns[name] ?? [])],
        delimiter: descriptor.delimiter,
        hasHeader: descriptor.header,
      },
    ]),
  );
  datasets["journalinstance.csv"].rows = [{ ID: "1", Name_lang: "归属副本", MapID: "1", BackgroundFileDataID: "0" }];
  datasets["journalencounter.csv"].rows = [
    { ID: "10", JournalInstanceID: "1", DungeonEncounterID: "900", Name_lang: "mapped" },
    { ID: "11", JournalInstanceID: "0", DungeonEncounterID: "901", Name_lang: "global encounter" },
  ];
  datasets["journalencountercreature.csv"].rows = [
    { ID: "20", JournalEncounterID: "11", Name_lang: "global creature" },
  ];
  datasets["journalencountersection.csv"].rows = [
    { ID: "30", JournalEncounterID: "11", Type: "2", Title_lang: "global mechanic" },
  ];
  const report = auditDataset({
    manifest: { clientBuild: "12.0.1.12345", locale: "zhCN" },
    datasets,
  });
  assert.equal(report.errors.length, 0);
  assert.equal(report.relationChecks.encounterInstance, 1);
  assert.equal(report.relationChecks.encounterWithoutJournalInstance, 1);
  assert.ok(report.warnings.some((warning) => warning.includes("journal_instance_id=NULL")));
});

test("treats SpellMisc rows without a Spell parent as warnings and keeps them out of plan asset references", () => {
  const datasets = Object.fromEntries(
    Object.entries(requiredDatasets).map(([name, descriptor]) => [
      name,
      {
        rows: [],
        headers: [...descriptor.columns, ...(auditRequiredColumns[name] ?? [])],
        delimiter: descriptor.delimiter,
        hasHeader: descriptor.header,
      },
    ]),
  );
  datasets["spellmisc.csv"].rows = [{ ID: "1", SpellID: "999", DifficultyID: "3", SpellIconFileDataID: "123" }];
  const report = auditDataset({
    manifest: { clientBuild: "12.0.1.12345", locale: "zhCN" },
    datasets,
  });
  assert.equal(report.status, "READY_FOR_APPLY_REVIEW");
  assert.ok(report.warnings.some((warning) => warning.includes("SpellMisc 1 references missing Spell 999")));
  assert.equal(report.errors.length, 0);
  assert.equal(report.counts.referencedAssetIds, 0);
});

test("expand migration remains additive and records legacy boss mapping mismatches", async () => {
  const migration = await readFile(
    new URL("../prisma/migrations/20261210130000_tactical_iteration_expand/migration.sql", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(migration, /\bDROP\s+(TABLE|COLUMN|INDEX|FOREIGN KEY)\b/i);
  assert.match(migration, /legacy_activity_strategy_mapping_issues/);
  assert.match(migration, /strategy\.`boss_id` <> target\.`boss_id`/);
  assert.match(migration, /SET target\.`strategy_id` = version\.`strategy_id`/);
  assert.match(migration, /uk_activity_strategy_entry_member_occurrence/);
  assert.match(migration, /chk_game_data_current_slot/);
  const createdTables = [...migration.matchAll(/CREATE TABLE `([^`]+)`/g)].map((match) => match[1]);
  assert.equal(new Set(createdTables).size, createdTables.length, "each table should be created exactly once");
  assert.equal((migration.match(/CREATE TABLE `boss_strategy_items`/g) ?? []).length, 1);
  assert.equal((migration.match(/CREATE TABLE `legacy_strategy_content_review_items`/g) ?? []).length, 1);
  assert.equal((migration.match(/INSERT INTO `boss_strategy_items`/g) ?? []).length, 2);
  assert.match(migration, /uk_boss_strategy_item_legacy_block/);
  assert.match(migration, /uk_boss_strategy_item_legacy_task/);
  assert.match(migration, /idx_boss_strategy_item_legacy_version/);
  assert.match(migration, /CREATE TABLE `game_data_import_staging_rows`/);
  assert.match(migration, /uk_game_data_import_stage_key/);
  assert.match(
    migration,
    /CREATE TABLE `game_encounters`[\s\S]*?`journal_instance_id` INTEGER UNSIGNED NULL[\s\S]*?PRIMARY KEY \(`journal_encounter_id`\)/,
  );
  assert.match(
    migration,
    /fk_game_encounter_instance` FOREIGN KEY \(`journal_instance_id`\)[\s\S]*?ON DELETE SET NULL/,
  );
  const noteInitialization = migration.match(/INSERT INTO `activity_boss_notes`[\s\S]*?;/)?.[0] ?? "";
  assert.match(noteInitialization, /SELECT target\.`id`[\s\S]*?FROM `activity_raid_targets` AS target/);
  assert.doesNotMatch(noteInitialization, /snapshot/i);
  assert.doesNotMatch(migration, /INSERT INTO `activity_strategy_task_(executions|entries)`/);
});

test("follow-up migration allows imported UNCLASSIFIED spells without rewriting applied migrations", async () => {
  const migration = await readFile(
    new URL("../prisma/migrations/20261211130000_allow_unclassified_game_spells/migration.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /DROP CHECK `chk_game_spell_source_type`/);
  assert.match(migration, /CHECK \(`source_type` IN \('ENCOUNTER', 'PLAYER', 'UNCLASSIFIED'\)\)/);

  const originalMigration = await readFile(
    new URL("../prisma/migrations/20261121030000_strategy_task_timeline/migration.sql", import.meta.url),
    "utf8",
  );
  assert.match(originalMigration, /source_type IN \('ENCOUNTER', 'PLAYER'\)/);
});

test("legacy tactics retirement requires a matching archive receipt before the first destructive statement", async () => {
  const migration = await readFile(
    new URL("../prisma/migrations/20261211170000_retire_legacy_tactics/migration.sql", import.meta.url),
    "utf8",
  );
  const guardAt = migration.indexOf("INSERT INTO `_ttz_tactics_archive_guard`");
  const firstDropAt = migration.indexOf("DROP TABLE `activity_strategy_snapshot_slots`");
  assert.ok(guardAt >= 0 && firstDropAt > guardAt);
  assert.match(migration, /EXISTS \([\s\S]*?\) OR \([\s\S]*?\),\s*0,\s*1/);
  assert.match(migration, /source_strategy_item_count` = \(SELECT COUNT\(\*\) FROM `boss_strategy_items`\)/);
  assert.match(migration, /source_snapshot_count` = \(SELECT COUNT\(\*\) FROM `activity_strategy_snapshots`\)/);
  assert.match(migration, /source_mapping_issue_count` = 0/);
  assert.match(migration, /\(SELECT COUNT\(\*\) FROM `boss_strategy_versions`\) = 0/);
  assert.match(migration, /`strategy_version_id` IS NOT NULL\) = 0/);
  assert.match(migration, /`legacy_source_task_id` IS NOT NULL\) = 0/);
  assert.ok(
    migration.indexOf("DROP FOREIGN KEY `fk_activity_raid_target_strategy_version`") <
      migration.indexOf("DROP TABLE `boss_strategy_versions`"),
  );
  assert.match(migration, /DROP COLUMN `strategy_version_id`/);
  assert.match(migration, /DROP COLUMN `legacy_source_task_id`/);
});

test("full-build reconciliation protects encounters/instances that own user-authored creature GIFs", async () => {
  const applySource = await readFile(new URL("./wowdata-apply.mjs", import.meta.url), "utf8");
  assert.match(applySource, /preserved_creature\.gif_asset_key IS NOT NULL/);
  assert.match(
    applySource,
    /game_encounters AS preserved_encounter INNER JOIN game_encounter_creatures AS preserved_creature/,
  );
  assert.match(
    applySource,
    /preserved_encounter\.journal_instance_id = dest\.`journal_instance_id` AND preserved_creature\.gif_asset_key IS NOT NULL/,
  );
  assert.doesNotMatch(applySource, /INNER JOIN game_spells AS legacy_spell/);
  assert.doesNotMatch(applySource, /boss_strategy_tasks|activity_strategy_snapshot_tasks/);
  assert.match(applySource, /boss_strategy_items AS preserved_item WHERE preserved_item\.player_spell_id/);
});

test("CLI verifies a manifest bundle, emits a report, and remains dry-run only", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "ttz-wowdata-preflight-"));
  const build = "12.0.1.12345";
  const bundleDirectory = path.join(directory, `build-${build}-zhCN`);
  await mkdir(bundleDirectory);
  const reviewedPlanPath = `${directory}-review.json`;
  const cosKeyManifestPath = `${directory}-cos-key-manifest.json`;
  try {
    const fileRows = {
      "journalinstance.csv": [
        [
          "ID",
          "Name_lang",
          "Description_lang",
          "MapID",
          "BackgroundFileDataID",
          "ButtonFileDataID",
          "ButtonSmallFileDataID",
          "LoreFileDataID",
        ],
        ["1", "Raid", "", "2", "100", "0", "0", "0"],
      ],
      "journalencounter.csv": [
        [
          "ID",
          "Name_lang",
          "Description_lang",
          "JournalInstanceID",
          "DungeonEncounterID",
          "OrderIndex",
          "FirstSectionID",
          "DifficultyMask",
        ],
        ["10", "Boss", "", "1", "900", "1", "50", "3"],
      ],
      "journalencountercreature.csv": [
        [
          "ID",
          "Name_lang",
          "Description_lang",
          "JournalEncounterID",
          "CreatureDisplayInfoID",
          "FileDataID",
          "OrderIndex",
          "UiModelSceneID",
        ],
        ["20", "Creature", "", "10", "30", "0", "1", "0"],
      ],
      "creaturedisplayinfo.csv": [
        ["ID", "ModelID", "PortraitTextureFileDataID"],
        ["30", "40", "0"],
      ],
      "creaturemodeldata.csv": [
        ["ID", "FileDataID", "ModelScale", "CollisionWidth", "CollisionHeight"],
        ["40", "200", "1", "1", "2"],
      ],
      "journalencountersection.csv": [
        [
          "ID",
          "Title_lang",
          "BodyText_lang",
          "JournalEncounterID",
          "OrderIndex",
          "ParentSectionID",
          "FirstChildSectionID",
          "NextSiblingSectionID",
          "Type",
          "SpellID",
          "IconFileDataID",
          "DifficultyMask",
        ],
        ["50", "Mechanic", "Text", "10", "1", "0", "0", "0", "2", "60", "101", "3"],
      ],
      "spell.csv": [
        ["ID", "NameSubtext_lang", "Description_lang", "AuraDescription_lang"],
        ["60", "", "Text", ""],
      ],
      "spellname.csv": [
        ["ID", "Name_lang"],
        ["60", "Spell"],
      ],
      "spellmisc.csv": [
        ["ID", "SpellID", "DifficultyID", "SpellIconFileDataID"],
        ["70", "60", "0", "102"],
      ],
      "verified-listfile.csv": [
        ["100", "interface/background/raid.blp"],
        ["101", "interface/icons/mechanic.blp"],
        ["102", "interface/icons/spell.blp"],
      ],
    };
    const files = {};
    for (const [name, rows] of Object.entries(fileRows)) {
      const descriptor = requiredDatasets[name];
      const content = `${rows.map((row) => row.join(descriptor.delimiter)).join("\n")}\n`;
      await writeFile(path.join(bundleDirectory, name), content);
      files[name] = {
        fileName: name,
        sha256: sha256(content),
        rowCount: descriptor.header ? rows.length - 1 : rows.length,
        delimiter: descriptor.delimiter,
        hasHeader: descriptor.header,
        clientBuild: "12.0.1.12345",
        locale: "zhCN",
      };
    }
    await writeFile(
      path.join(bundleDirectory, "manifest.json"),
      JSON.stringify({
        schemaVersion: 1,
        clientBuild: "12.0.1.12345",
        locale: "zhCN",
        exporter: { name: "test-exporter", version: "1.0" },
        definitionsRevision: "test-revision",
        files,
      }),
    );
    await writeFile(
      cosKeyManifestPath,
      JSON.stringify({
        schemaVersion: 1,
        source: "cos-object-listing",
        mappings: [
          { sourcePath: "interface/background/raid.blp", cosKey: "Interface/BACKGROUND/Raid.png" },
          { sourcePath: "interface/icons/mechanic.blp", cosKey: "Interface/ICONS/Mechanic.png" },
          { sourcePath: "interface/icons/spell.blp", cosKey: "Interface/Icons/Spell.png" },
        ],
      }),
    );
    const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "wowdata-preflight.mjs");
    const result = spawnSync(process.execPath, [cli, "--input", build], {
      encoding: "utf8",
      env: { ...process.env, TTZ_WOWDATA_PATH: directory, DATABASE_URL: "", COS_SECRET_ID: "", COS_SECRET_KEY: "" },
    });
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.status, "READY_FOR_APPLY_REVIEW");
    assert.equal(report.applyAllowed, false);
    assert.deepEqual(report.sideEffects, { database: false, cos: false, import: false });
    assert.equal(report.fileChecks.find((file) => file.name === "journalinstance.csv").verified, true);

    const planCli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "wowdata-import-plan-cli.mjs");
    const planResult = spawnSync(
      process.execPath,
      [planCli, "--input", build, "--cos-key-manifest", cosKeyManifestPath, "--output", reviewedPlanPath],
      {
        encoding: "utf8",
        env: { ...process.env, TTZ_WOWDATA_PATH: directory, DATABASE_URL: "", COS_SECRET_ID: "", COS_SECRET_KEY: "" },
      },
    );
    assert.equal(planResult.status, 0, planResult.stderr);
    const importPlanOutput = JSON.parse(planResult.stdout);
    assert.equal(importPlanOutput.persistenceAttempted, false);
    assert.equal(importPlanOutput.plan.applyEligible, true);
    assert.equal(importPlanOutput.operation, "FULL_IMPORT");
    assert.deepEqual(importPlanOutput.plan.blockedReasons, []);
    assert.equal(importPlanOutput.plan.cosKeyManifestSha256, sha256(await readFile(cosKeyManifestPath)));
    assert.match(importPlanOutput.reviewFileSha256, /^[a-f0-9]{64}$/);
    const reviewArtifact = JSON.parse(await readFile(reviewedPlanPath, "utf8"));
    assert.equal(reviewArtifact.reviewSchemaVersion, 1);
    assert.equal(reviewArtifact.operation, "FULL_IMPORT");
    assert.equal(Object.hasOwn(reviewArtifact.plan, "rows"), false);
    assert.equal(Object.hasOwn(reviewArtifact.preview, "bossMappings"), false);
    assert.equal(reviewArtifact.preview.journalInstances[0].backgroundAssetKey, "Interface/BACKGROUND/Raid.png");
    assert.equal(reviewArtifact.preview.mechanics[0].iconAssetKey, "Interface/ICONS/Mechanic.png");
    assert.equal(reviewArtifact.preview.spells[0].iconAssetKey, "Interface/Icons/Spell.png");

    const assetRefreshPlanPath = `${directory}-asset-refresh-review.json`;
    const assetRefreshResult = spawnSync(
      process.execPath,
      [
        planCli,
        "--input",
        build,
        "--cos-key-manifest",
        cosKeyManifestPath,
        "--asset-refresh-only",
        "--output",
        assetRefreshPlanPath,
      ],
      {
        encoding: "utf8",
        env: { ...process.env, TTZ_WOWDATA_PATH: directory, DATABASE_URL: "", COS_SECRET_ID: "", COS_SECRET_KEY: "" },
      },
    );
    assert.equal(assetRefreshResult.status, 0, assetRefreshResult.stderr);
    const assetRefreshArtifact = JSON.parse(await readFile(assetRefreshPlanPath, "utf8"));
    assert.equal(assetRefreshArtifact.operation, "ASSET_KEY_REFRESH");
    assert.equal(assetRefreshArtifact.plan.planSha256, reviewArtifact.plan.planSha256);

    const blockedApply = spawnSync(
      process.execPath,
      [
        planCli,
        "--input",
        build,
        "--cos-key-manifest",
        cosKeyManifestPath,
        "--plan-input",
        reviewedPlanPath,
        "--apply",
        "--reconcile-full-build",
        "--expected-database",
        "ttz",
        "--confirm-plan-sha256",
        "0".repeat(64),
      ],
      {
        encoding: "utf8",
        env: { ...process.env, TTZ_WOWDATA_PATH: directory, DATABASE_URL: "", COS_SECRET_ID: "", COS_SECRET_KEY: "" },
      },
    );
    assert.equal(blockedApply.status, 2);
    assert.match(blockedApply.stderr, /confirm-plan-sha256/);

    const blockedWithConfirmedHash = spawnSync(
      process.execPath,
      [
        planCli,
        "--input",
        build,
        "--cos-key-manifest",
        cosKeyManifestPath,
        "--plan-input",
        reviewedPlanPath,
        "--apply",
        "--reconcile-full-build",
        "--expected-database",
        "ttz",
        "--confirm-plan-sha256",
        importPlanOutput.reviewFileSha256,
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          TTZ_WOWDATA_PATH: directory,
          DATABASE_URL: "mysql://tester:tester@127.0.0.1:3306/not-ttz",
          COS_SECRET_ID: "",
          COS_SECRET_KEY: "",
        },
      },
    );
    assert.equal(blockedWithConfirmedHash.status, 2);
    assert.match(blockedWithConfirmedHash.stderr, /expected explicit/);
  } finally {
    await rm(reviewedPlanPath, { force: true });
    await rm(`${directory}-asset-refresh-review.json`, { force: true });
    await rm(cosKeyManifestPath, { force: true });
    await rm(directory, { recursive: true, force: true });
  }
});
