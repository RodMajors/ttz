import { createHash } from "node:crypto";
import { createCosKeyIndex } from "./wowdata-cos-key-manifest.mjs";
import { normalizeAssetPath } from "./wowdata-preflight-core.mjs";

/** Build a deterministic DB row projection without connecting to MySQL or COS. */
export function buildWowDataImportPlan({
  manifest,
  datasets,
  auditReport,
  manifestSha256,
  cosKeyManifest,
  cosKeyManifestSha256,
}) {
  const blockedReasons = [];
  const projectionErrors = [];
  if (!auditReport) blockedReasons.push("PREFLIGHT_REPORT_REQUIRED");
  if (auditReport?.errors?.length) blockedReasons.push("PREFLIGHT_ERRORS_PRESENT");
  if (!manifestSha256) blockedReasons.push("MANIFEST_HASH_REQUIRED");
  let cosKeyMap = null;
  let ambiguousCosPaths = new Set();
  if (cosKeyManifest) {
    if (!cosKeyManifestSha256) blockedReasons.push("COS_KEY_MANIFEST_HASH_REQUIRED");
    try {
      const cosKeyIndex = createCosKeyIndex(cosKeyManifest);
      cosKeyMap = cosKeyIndex.mapping;
      ambiguousCosPaths = cosKeyIndex.ambiguousPaths;
    } catch (error) {
      blockedReasons.push("COS_KEY_MANIFEST_INVALID");
      projectionErrors.push({
        code: "COS_KEY_MANIFEST_INVALID",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  } else {
    blockedReasons.push("COS_KEY_MANIFEST_REQUIRED");
  }

  const build = manifest?.clientBuild;
  const locale = manifest?.locale;
  const spellRows = datasets["spell.csv"]?.rows ?? [];
  const sourceSpellIds = new Set(spellRows.map((row) => toNullableId(row.ID)).filter((id) => id != null));
  const sourceSpellRecordCount = sourceSpellIds.size;
  const encounterReferencedSpellIds = collectEncounterReferencedSpellIds(datasets, projectionErrors);
  const unclassifiedSpellCount = [...sourceSpellIds].filter(
    (spellId) => !encounterReferencedSpellIds.has(spellId),
  ).length;
  if (!build || !locale) blockedReasons.push("BUILD_LOCALE_REQUIRED");

  const rows = Object.fromEntries(
    [
      "journalInstances",
      "encounters",
      "creatureModels",
      "encounterCreatures",
      "encounterSections",
      "spells",
      "spellVariants",
    ].map((name) => [name, []]),
  );
  const plannedSpellRowsById = new Map();
  const warnings = [...(auditReport?.warnings ?? [])];
  if (unclassifiedSpellCount) {
    warnings.push(
      `${unclassifiedSpellCount} Spell records are included as UNCLASSIFIED; DB2 does not identify these as player skills, so the importer will not guess PLAYER or class/spec metadata`,
    );
  }
  const byId = (name) =>
    new Map((datasets[name]?.rows ?? []).map((row) => [toNullableId(row.ID), row]).filter(([id]) => id != null));
  const instances = byId("journalinstance.csv");
  const encounters = byId("journalencounter.csv");
  const encounterCreatures = byId("journalencountercreature.csv");
  const displayInfos = byId("creaturedisplayinfo.csv");
  const creatureModelRows = byId("creaturemodeldata.csv");
  const spells = byId("spell.csv");
  const spellNames = byId("spellname.csv");

  const listfile = new Map();
  const missingCosPaths = new Set();
  const ambiguousReferencedCosPaths = new Set();
  for (const [index, row] of (datasets["verified-listfile.csv"]?.rows ?? []).entries()) {
    const fileDataId = toNullableId(row[0]);
    const sourcePath = row[1]?.trim();
    if (fileDataId != null && sourcePath) listfile.set(fileDataId, sourcePath);
    else warnings.push(`verified-listfile row ${index + 1} is not eligible for asset projection`);
  }
  if (listfile.size) {
    warnings.push(
      "Asset references are resolved to exact, case-preserving COS PNG keys from the reviewed object-list manifest",
    );
  }
  const assetKey = (value) => {
    const fileDataId = toNullableId(value, true);
    if (fileDataId == null || !listfile.has(fileDataId) || !cosKeyMap) return null;
    const sourcePath = normalizeAssetPath(listfile.get(fileDataId));
    if (ambiguousCosPaths.has(sourcePath)) {
      ambiguousReferencedCosPaths.add(sourcePath);
      return null;
    }
    const cosKey = cosKeyMap.get(sourcePath);
    if (!cosKey) missingCosPaths.add(sourcePath);
    return cosKey ?? null;
  };
  for (const row of instances.values()) {
    rows.journalInstances.push({
      journalInstanceId: Number(row.ID),
      mapId: numberOrNull(row.MapID, true),
      name: requiredName(row.Name_lang, `JournalInstance ${row.ID}`, projectionErrors),
      description: nullableText(row.Description_lang),
      backgroundFileId: numberOrNull(row.BackgroundFileDataID, true),
      backgroundAssetKey: assetKey(row.BackgroundFileDataID),
      sourceBuild: build,
      locale,
    });
  }

  for (const row of encounters.values()) {
    rows.encounters.push({
      journalEncounterId: Number(row.ID),
      journalInstanceId: numberOrNull(row.JournalInstanceID, true),
      dungeonEncounterId: numberOrNull(row.DungeonEncounterID, true),
      name: requiredName(row.Name_lang, `JournalEncounter ${row.ID}`, projectionErrors),
      description: nullableText(row.Description_lang),
      orderIndex: numberOrZero(row.OrderIndex),
      firstSectionId: numberOrNull(row.FirstSectionID, true),
      difficultyMask: signedBigIntOrNull(
        row.DifficultyMask,
        `JournalEncounter ${row.ID}.DifficultyMask`,
        projectionErrors,
      ),
      sourceBuild: build,
      locale,
    });
  }

  const referencedModelIds = new Set();
  for (const row of encounterCreatures.values()) {
    const displayId = toNullableId(row.CreatureDisplayInfoID, true);
    const display = displayId == null ? null : displayInfos.get(displayId);
    const modelId = display ? toNullableId(display.ModelID, true) : null;
    if (modelId != null) referencedModelIds.add(modelId);
    rows.encounterCreatures.push({
      journalEncounterCreatureId: Number(row.ID),
      journalEncounterId: Number(row.JournalEncounterID),
      name: requiredName(row.Name_lang, `JournalEncounterCreature ${row.ID}`, projectionErrors),
      description: nullableText(row.Description_lang),
      orderIndex: numberOrZero(row.OrderIndex),
      creatureDisplayInfoId: displayId == null ? null : Number(displayId),
      modelId: modelId == null ? null : Number(modelId),
      uiModelSceneId: numberOrNull(row.UiModelSceneID, true),
      gifAssetKey: null,
      sourceBuild: build,
      locale,
    });
  }

  for (const row of datasets["journalencountersection.csv"]?.rows ?? []) {
    const iconFileDataId = numberOrNull(row.IconFileDataID, true);
    const iconCreatureDisplayInfoId = toNullableId(row.IconCreatureDisplayInfoID, true);
    const display = iconCreatureDisplayInfoId == null ? null : displayInfos.get(iconCreatureDisplayInfoId);
    const modelId = display ? toNullableId(display.ModelID, true) : null;
    if (modelId != null) referencedModelIds.add(modelId);
    const spellId = numberOrNull(row.SpellID, true);
    rows.encounterSections.push({
      journalEncounterSectionId: Number(row.ID),
      journalEncounterId: Number(row.JournalEncounterID),
      parentSectionId: numberOrZero(row.ParentSectionID),
      firstChildSectionId: numberOrZero(row.FirstChildSectionID),
      nextSiblingSectionId: numberOrZero(row.NextSiblingSectionID),
      orderIndex: numberOrZero(row.OrderIndex),
      sourceType: Number(row.Type),
      title: nullableText(row.Title_lang),
      bodyText: nullableText(row.BodyText_lang),
      iconCreatureDisplayInfoId: iconCreatureDisplayInfoId == null ? null : Number(iconCreatureDisplayInfoId),
      modelId: modelId == null ? null : Number(modelId),
      uiModelSceneId: numberOrNull(row.UiModelSceneID, true),
      spellId: spellId === 0 ? null : spellId,
      iconFileDataId,
      iconAssetKey: assetKey(iconFileDataId),
      gifAssetKey: null,
      difficultyMask: signedBigIntOrNull(
        row.DifficultyMask,
        `JournalEncounterSection ${row.ID}.DifficultyMask`,
        projectionErrors,
      ),
      sourceBuild: build,
      locale,
    });
  }

  for (const modelId of referencedModelIds) {
    const row = creatureModelRows.get(modelId);
    if (!row) continue;
    rows.creatureModels.push({
      modelId: Number(modelId),
      modelFileDataId: numberOrNull(row.FileDataID, true),
      modelScale: numberOrNull(row.ModelScale),
      collisionWidth: numberOrNull(row.CollisionWidth),
      collisionHeight: numberOrNull(row.CollisionHeight),
      sourceBuild: build,
    });
  }

  const spellName = new Map([...spellNames].map(([id, row]) => [id, row.Name_lang ?? ""]));
  const miscRows = datasets["spellmisc.csv"]?.rows ?? [];
  const defaultMiscBySpell = new Map();
  for (const row of miscRows) {
    const spellId = toNullableId(row.SpellID);
    if (spellId == null || !spells.has(spellId)) continue;
    const difficultyId = numberOrNull(row.DifficultyID);
    const iconFileDataId = numberOrNull(row.SpellIconFileDataID, true);
    if (spellId == null || difficultyId == null) continue;
    const variant = {
      spellId: Number(spellId),
      difficultyId,
      spellIconFileDataId: iconFileDataId,
      iconAssetKey: assetKey(iconFileDataId),
      sourceBuild: build,
    };
    rows.spellVariants.push(variant);
    const variantKey = `${spellId}:${difficultyId}`;
    const priorVariant = plannedSpellRowsById.get(variantKey);
    if (priorVariant && JSON.stringify(priorVariant) !== JSON.stringify(variant)) {
      projectionErrors.push({ code: "CONFLICTING_SPELL_DIFFICULTY_VARIANTS", spellId, difficultyId });
    } else {
      plannedSpellRowsById.set(variantKey, variant);
    }
    if (difficultyId === 0 && !defaultMiscBySpell.has(spellId)) {
      defaultMiscBySpell.set(spellId, { spellIconFileDataId: iconFileDataId, iconAssetKey: assetKey(iconFileDataId) });
    }
  }
  for (const [spellId, row] of spells) {
    const name = spellName.get(spellId) ?? "";
    const defaultMisc = defaultMiscBySpell.get(spellId);
    rows.spells.push({
      spellId: Number(spellId),
      name,
      nameSubtext: nullableText(row.NameSubtext_lang),
      description: nullableText(row.Description_lang),
      auraDescription: nullableText(row.AuraDescription_lang),
      spellIconFileDataId: defaultMisc?.spellIconFileDataId ?? null,
      iconAssetKey: defaultMisc?.iconAssetKey ?? null,
      sourceBuild: build,
      locale,
      isSearchable: Boolean(name.trim()),
      sourceType: encounterReferencedSpellIds.has(spellId) ? "ENCOUNTER" : "UNCLASSIFIED",
      isActive: true,
    });
  }

  if (missingCosPaths.size) {
    warnings.push(
      `${missingCosPaths.size} verified ListFile asset path(s) have no matching current COS object; those asset references will be stored as NULL`,
    );
  }
  if (ambiguousReferencedCosPaths.size) {
    const sample = [...ambiguousReferencedCosPaths].sort().slice(0, 10).join(", ");
    warnings.push(
      `${ambiguousReferencedCosPaths.size} verified ListFile asset path(s) have multiple case-variant COS objects with different or incomplete ETag/size metadata; those asset references will be stored as NULL. Resolve them by reviewing the manifest candidates${sample ? ` (sample: ${sample})` : ""}`,
    );
  }

  const rowCounts = Object.fromEntries(Object.entries(rows).map(([name, values]) => [name, values.length]));
  validateProjectedRows(rows, projectionErrors);
  if (projectionErrors.length) blockedReasons.push("ROW_PROJECTION_VALIDATION_FAILED");
  let maxStagedPayloadBytes = 0;
  for (const entityRows of Object.values(rows)) {
    for (const row of entityRows) {
      maxStagedPayloadBytes = Math.max(maxStagedPayloadBytes, Buffer.byteLength(stableJson(row), "utf8"));
    }
  }
  const importRowsSha256 = sha256(JSON.stringify(rows));
  const planIdentity = {
    projectionSchemaVersion: 1,
    manifestSha256: manifestSha256 ?? null,
    cosKeyManifestSha256: cosKeyManifestSha256 ?? null,
    clientBuild: build ?? null,
    locale: locale ?? null,
    rowCounts,
    maxStagedPayloadBytes,
    importRowsSha256,
    sourceCounts: {
      spellRecords: sourceSpellRecordCount,
      encounterReferencedSpells: encounterReferencedSpellIds.size,
      unclassifiedSpellsIncluded: unclassifiedSpellCount,
    },
    assetPathSource: "verified-listfile+cos-key-manifest",
  };
  const planSha256 = sha256(JSON.stringify(planIdentity));
  return {
    schemaVersion: 1,
    clientBuild: build ?? null,
    locale: locale ?? null,
    manifestSha256: manifestSha256 ?? null,
    cosKeyManifestSha256: cosKeyManifestSha256 ?? null,
    planSha256,
    importRowsSha256,
    planIdentity,
    rowCounts,
    sourceCounts: planIdentity.sourceCounts,
    maxStagedPayloadBytes,
    warnings,
    projectionErrors,
    blockedReasons: [...new Set(blockedReasons)],
    applyEligible: blockedReasons.length === 0,
    rows,
  };
}

function collectEncounterReferencedSpellIds(datasets, errors) {
  const result = new Set();
  for (const row of datasets["journalencountersection.csv"]?.rows ?? []) {
    const rawSpellId = row.SpellID;
    if (rawSpellId == null || String(rawSpellId).trim() === "" || /^0+$/.test(String(rawSpellId).trim())) continue;
    if (!/^\d+$/.test(String(rawSpellId).trim())) {
      errors.push({ code: "SECTION_SPELL_ID_INVALID", sourceId: row.ID, value: String(rawSpellId) });
      continue;
    }
    const normalized = toNullableId(rawSpellId);
    if (normalized == null) {
      errors.push({ code: "SECTION_SPELL_ID_OUT_OF_RANGE", sourceId: row.ID, value: String(rawSpellId) });
      continue;
    }
    result.add(normalized);
  }
  return result;
}

function toNullableId(value, zeroIsNull = false) {
  if (value == null || String(value).trim() === "") return null;
  if (!/^\d+$/.test(String(value))) return null;
  const id = BigInt(value);
  if (id <= 0n && zeroIsNull) return null;
  if (id < 0n || id > 4_294_967_295n) return null;
  return id.toString();
}

function numberOrNull(value, zeroIsNull = false) {
  if (value == null || String(value).trim() === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number) || (zeroIsNull && number === 0)) return null;
  return number;
}

function numberOrZero(value) {
  return numberOrNull(value) ?? 0;
}

function signedBigIntOrNull(value, label, errors) {
  if (value == null || String(value).trim() === "") return null;
  if (!/^-?\d+$/.test(String(value))) {
    errors.push({ code: "SIGNED_BIGINT_VALUE_INVALID", source: label });
    return null;
  }
  const number = BigInt(value);
  if (number < -(1n << 63n) || number > (1n << 63n) - 1n) {
    errors.push({ code: "SIGNED_BIGINT_VALUE_OUT_OF_RANGE", source: label });
    return null;
  }
  return number.toString();
}

function nullableText(value) {
  return value == null || value === "" ? null : String(value);
}

function requiredName(value, label, errors) {
  if (value == null || String(value).trim() === "") {
    errors.push({ code: "REQUIRED_LOCALIZED_NAME_MISSING", source: label });
    return null;
  }
  return String(value);
}

function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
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

function validateProjectedRows(rows, errors) {
  const unsignedSpecs = {
    journalInstances: [
      ["mapId", 32],
      ["backgroundFileId", 32],
    ],
    encounters: [
      ["journalInstanceId", 32],
      ["dungeonEncounterId", 32],
      ["orderIndex", 16],
      ["firstSectionId", 32],
    ],
    creatureModels: [["modelFileDataId", 32]],
    encounterCreatures: [
      ["journalEncounterId", 32],
      ["orderIndex", 16],
      ["creatureDisplayInfoId", 32],
      ["modelId", 32],
      ["uiModelSceneId", 32],
    ],
    encounterSections: [
      ["journalEncounterId", 32],
      ["parentSectionId", 32],
      ["firstChildSectionId", 32],
      ["nextSiblingSectionId", 32],
      ["orderIndex", 16],
      ["sourceType", 8],
      ["iconCreatureDisplayInfoId", 32],
      ["modelId", 32],
      ["uiModelSceneId", 32],
      ["spellId", 32],
      ["iconFileDataId", 32],
    ],
    spells: [
      ["spellId", 32],
      ["spellIconFileDataId", 32],
    ],
    spellVariants: [
      ["spellId", 32],
      ["difficultyId", 32],
      ["spellIconFileDataId", 32],
    ],
  };
  for (const [table, fields] of Object.entries(unsignedSpecs)) {
    for (const row of rows[table]) {
      for (const [field, bits] of fields) {
        const value = row[field];
        if (value == null) continue;
        if (!Number.isSafeInteger(value) || value < 0 || BigInt(value) > (1n << BigInt(bits)) - 1n) {
          errors.push({ code: "UNSIGNED_COLUMN_VALUE_OUT_OF_RANGE", table, field, sourceId: identifyRow(table, row) });
        }
      }
    }
  }

  for (const [table, rowField, limits] of [
    ["journalInstances", "name", { name: 128, sourceBuild: 32, locale: 16 }],
    ["encounters", "name", { name: 128, sourceBuild: 32, locale: 16 }],
    ["encounterCreatures", "name", { name: 128, sourceBuild: 32, locale: 16 }],
    ["encounterSections", null, { title: 255, sourceBuild: 32, locale: 16 }],
    ["spells", null, { name: 128, nameSubtext: 255, sourceBuild: 32, locale: 16 }],
    ["spellVariants", null, { sourceBuild: 32, iconAssetKey: 512 }],
  ]) {
    const selectedRows = rows[table];
    for (const row of selectedRows) {
      for (const [field, max] of Object.entries(limits)) {
        if (row[field] != null && String(row[field]).length > max) {
          errors.push({ code: "VARCHAR_COLUMN_VALUE_TOO_LONG", table, field, max, sourceId: identifyRow(table, row) });
        }
      }
      if (rowField && row[rowField] == null) {
        errors.push({
          code: "REQUIRED_LOCALIZED_NAME_MISSING",
          table,
          field: rowField,
          sourceId: identifyRow(table, row),
        });
      }
    }
  }

  for (const row of rows.spells) {
    if (
      Buffer.byteLength(row.description ?? "", "utf8") > 16_777_215 ||
      Buffer.byteLength(row.auraDescription ?? "", "utf8") > 16_777_215
    ) {
      errors.push({ code: "MEDIUMTEXT_VALUE_TOO_LONG", table: "spells", sourceId: row.spellId });
    }
  }
  for (const row of [
    ...rows.journalInstances,
    ...rows.encounters,
    ...rows.encounterCreatures,
    ...rows.encounterSections,
  ]) {
    for (const field of ["backgroundAssetKey", "iconAssetKey", "sourceBuild", "locale", "description", "bodyText"]) {
      const max = field.endsWith("AssetKey") ? 512 : field === "sourceBuild" ? 32 : field === "locale" ? 16 : null;
      if (max != null && row[field] != null && String(row[field]).length > max) {
        errors.push({ code: "VARCHAR_COLUMN_VALUE_TOO_LONG", field, max, sourceId: identifyRow(null, row) });
      }
      if (
        (field === "description" || field === "bodyText") &&
        row[field] != null &&
        Buffer.byteLength(row[field], "utf8") > 16_777_215
      ) {
        errors.push({ code: "MEDIUMTEXT_VALUE_TOO_LONG", field, sourceId: identifyRow(null, row) });
      }
    }
  }
  for (const [table, fields] of [
    ["journalInstances", ["backgroundAssetKey"]],
    ["encounterSections", ["iconAssetKey", "gifAssetKey"]],
    ["encounterCreatures", ["gifAssetKey"]],
    ["spells", ["iconAssetKey"]],
    ["spellVariants", ["iconAssetKey"]],
  ]) {
    for (const row of rows[table]) {
      for (const field of fields) {
        if (row[field] != null && String(row[field]).length > 512) {
          errors.push({
            code: "ASSET_KEY_COLUMN_VALUE_TOO_LONG",
            table,
            field,
            max: 512,
            sourceId: identifyRow(table, row),
          });
        }
      }
    }
  }
}

function identifyRow(_table, row) {
  return (
    row.journalInstanceId ??
    row.journalEncounterId ??
    row.journalEncounterCreatureId ??
    row.journalEncounterSectionId ??
    row.modelId ??
    row.spellId ??
    row.fileDataId ??
    null
  );
}
