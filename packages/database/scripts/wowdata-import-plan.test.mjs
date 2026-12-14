import assert from "node:assert/strict";
import test from "node:test";
import { buildWowDataImportPlan } from "./wowdata-import-plan.mjs";

const manifest = { clientBuild: "12.0.1.12345", locale: "zhCN" };
const auditReport = {
  errors: [],
  warnings: [],
};

function fixtureDatasets() {
  return {
    "journalinstance.csv": {
      rows: [{ ID: "1", Name_lang: "团队副本", Description_lang: "", MapID: "2", BackgroundFileDataID: "100" }],
    },
    "journalencounter.csv": {
      rows: [
        {
          ID: "10",
          JournalInstanceID: "1",
          DungeonEncounterID: "900",
          Name_lang: "首领",
          Description_lang: "",
          OrderIndex: "1",
          FirstSectionID: "50",
          DifficultyMask: "-1",
        },
      ],
    },
    "journalencountercreature.csv": {
      rows: [
        {
          ID: "20",
          JournalEncounterID: "10",
          Name_lang: "首领生物",
          Description_lang: "",
          CreatureDisplayInfoID: "30",
          FileDataID: "100",
          OrderIndex: "1",
          UiModelSceneID: "0",
        },
      ],
    },
    "creaturedisplayinfo.csv": { rows: [{ ID: "30", ModelID: "40", PortraitTextureFileDataID: "0" }] },
    "creaturemodeldata.csv": {
      rows: [{ ID: "40", FileDataID: "100", ModelScale: "1", CollisionWidth: "2", CollisionHeight: "3" }],
    },
    "journalencountersection.csv": {
      rows: [
        {
          ID: "50",
          JournalEncounterID: "10",
          ParentSectionID: "0",
          FirstChildSectionID: "0",
          NextSiblingSectionID: "0",
          OrderIndex: "1",
          Type: "2",
          Title_lang: "重击",
          BodyText_lang: "躲避",
          SpellID: "60",
          IconFileDataID: "100",
          DifficultyMask: "-1",
        },
      ],
    },
    "spell.csv": {
      rows: [
        { ID: "60", NameSubtext_lang: "", Description_lang: "技能描述", AuraDescription_lang: "" },
        { ID: "61", NameSubtext_lang: "", Description_lang: "未分类玩家技能", AuraDescription_lang: "" },
      ],
    },
    "spellname.csv": {
      rows: [
        { ID: "60", Name_lang: "重击" },
        { ID: "61", Name_lang: "尚未分类的玩家技能" },
      ],
    },
    "spellmisc.csv": {
      rows: [
        { ID: "70", SpellID: "60", DifficultyID: "0", SpellIconFileDataID: "100" },
        { ID: "71", SpellID: "61", DifficultyID: "0", SpellIconFileDataID: "100" },
        { ID: "72", SpellID: "999", DifficultyID: "3", SpellIconFileDataID: "103" },
      ],
    },
    "verified-listfile.csv": {
      rows: [
        ["100", "Interface\\Icons\\Test.blp"],
        ["103", "Interface\\Icons\\Unused-missing-spell.blp"],
      ],
    },
  };
}

test("projects source data and original verified asset paths into TTZ rows", () => {
  const plan = buildWowDataImportPlan({
    manifest,
    datasets: fixtureDatasets(),
    auditReport,
    manifestSha256: "a".repeat(64),
  });

  assert.equal(plan.applyEligible, true);
  assert.deepEqual(plan.blockedReasons, []);
  assert.equal(plan.rowCounts.journalInstances, 1);
  assert.equal(plan.rowCounts.encounters, 1);
  assert.equal(plan.rowCounts.creatureModels, 1);
  assert.equal(plan.rowCounts.encounterCreatures, 1);
  assert.equal(plan.rowCounts.encounterSections, 1);
  assert.equal(plan.rowCounts.spells, 2);
  assert.equal(plan.rowCounts.spellVariants, 2);
  assert.deepEqual(plan.sourceCounts, {
    spellRecords: 2,
    encounterReferencedSpells: 1,
    unclassifiedSpellsIncluded: 1,
  });
  assert.equal(plan.rows.encounters[0].difficultyMask, "-1");
  assert.equal(plan.rows.encounterCreatures[0].modelId, 40);
  assert.equal(plan.rows.encounterCreatures[0].gifAssetKey, null);
  assert.equal(plan.rows.spells[0].sourceType, "ENCOUNTER");
  assert.equal(plan.rows.spells[0].iconAssetKey, "Interface/Icons/Test.blp");
  assert.equal(plan.rows.spells[1].sourceType, "UNCLASSIFIED");
  assert.equal(plan.rows.spells[1].isSearchable, true);
  assert.equal(plan.rows.spellVariants[1].spellId, 61);
  assert.equal(
    plan.rows.spellVariants.some((variant) => variant.spellId === 999),
    false,
  );
  assert.ok(plan.warnings.some((warning) => warning.includes("UNCLASSIFIED")));
  assert.ok(plan.warnings.some((warning) => warning.includes(".blp is converted to .png")));
  assert.equal(Object.hasOwn(plan.rows, "raidMappings"), false);
  assert.equal(Object.hasOwn(plan.rows, "bossMappings"), false);
  assert.match(plan.planSha256, /^[a-f0-9]{64}$/);
});

test("mapping curation and COS object existence are outside the data bundle import plan", () => {
  const plan = buildWowDataImportPlan({
    manifest,
    datasets: fixtureDatasets(),
    auditReport: { errors: [], warnings: [] },
    manifestSha256: "a".repeat(64),
  });

  assert.equal(plan.applyEligible, true);
  assert.deepEqual(plan.blockedReasons, []);
});

test("keeps verified content and stores the game path without requiring a COS key map", () => {
  const plan = buildWowDataImportPlan({
    manifest,
    datasets: fixtureDatasets(),
    auditReport: {
      ...auditReport,
    },
    manifestSha256: "a".repeat(64),
  });

  assert.equal(plan.applyEligible, true);
  assert.equal(plan.rows.journalInstances[0].name, "团队副本");
  assert.equal(plan.rows.journalInstances[0].backgroundAssetKey, "Interface/Icons/Test.blp");
  assert.equal(plan.rows.spells[0].name, "重击");
  assert.equal(plan.rows.spells[0].iconAssetKey, "Interface/Icons/Test.blp");
  assert.ok(plan.warnings.some((warning) => warning.includes(".blp is converted to .png")));
});

test("blocks rows that cannot fit the target schema instead of deferring failure to apply", () => {
  const datasets = fixtureDatasets();
  datasets["journalinstance.csv"].rows[0].Name_lang = "";
  const plan = buildWowDataImportPlan({
    manifest,
    datasets,
    auditReport: { ...auditReport, errors: [] },
    manifestSha256: "a".repeat(64),
  });
  assert.equal(plan.applyEligible, false);
  assert.ok(plan.blockedReasons.includes("ROW_PROJECTION_VALIDATION_FAILED"));
  assert.ok(plan.projectionErrors.some((error) => error.code === "REQUIRED_LOCALIZED_NAME_MISSING"));
});

test("projects sentinel encounters as unassigned while retaining their mechanic/creature children", () => {
  const datasets = fixtureDatasets();
  datasets["journalencounter.csv"].rows.push({
    ID: "11",
    Name_lang: "Global encounter",
    Description_lang: "",
    JournalInstanceID: "0",
    DungeonEncounterID: "901",
    OrderIndex: "2",
    FirstSectionID: "51",
    DifficultyMask: "-1",
  });
  datasets["journalencountercreature.csv"].rows.push({
    ID: "21",
    Name_lang: "Global creature",
    Description_lang: "",
    JournalEncounterID: "11",
    CreatureDisplayInfoID: "30",
    OrderIndex: "1",
    UiModelSceneID: "0",
  });
  datasets["journalencountersection.csv"].rows.push({
    ID: "51",
    Title_lang: "Global mechanic",
    BodyText_lang: "",
    JournalEncounterID: "11",
    OrderIndex: "1",
    ParentSectionID: "0",
    FirstChildSectionID: "0",
    NextSiblingSectionID: "0",
    Type: "2",
    SpellID: "0",
    IconFileDataID: "0",
    DifficultyMask: "-1",
  });
  const plan = buildWowDataImportPlan({
    manifest,
    datasets,
    auditReport,
    manifestSha256: "a".repeat(64),
  });
  assert.equal(plan.rows.encounters.find((row) => row.journalEncounterId === 11)?.journalInstanceId, null);
  assert.equal(
    plan.rows.encounterCreatures.find((row) => row.journalEncounterCreatureId === 21)?.journalEncounterId,
    11,
  );
  assert.equal(plan.rows.encounterSections.find((row) => row.journalEncounterSectionId === 51)?.journalEncounterId, 11);
  assert.equal(plan.applyEligible, true);
});
