import { createHash } from "node:crypto";

export const requiredDatasets = {
  "journalinstance.csv": {
    delimiter: ",",
    header: true,
    columns: ["ID", "Name_lang", "Description_lang", "MapID", "BackgroundFileDataID"],
  },
  "journalencounter.csv": {
    delimiter: ",",
    header: true,
    columns: [
      "ID",
      "Name_lang",
      "Description_lang",
      "JournalInstanceID",
      "DungeonEncounterID",
      "OrderIndex",
      "FirstSectionID",
      "DifficultyMask",
    ],
  },
  "journalencountercreature.csv": {
    delimiter: ",",
    header: true,
    columns: [
      "ID",
      "Name_lang",
      "Description_lang",
      "JournalEncounterID",
      "CreatureDisplayInfoID",
      "OrderIndex",
      "UiModelSceneID",
    ],
  },
  "creaturedisplayinfo.csv": { delimiter: ",", header: true, columns: ["ID", "ModelID"] },
  "creaturemodeldata.csv": {
    delimiter: ",",
    header: true,
    columns: ["ID", "FileDataID", "ModelScale", "CollisionWidth", "CollisionHeight"],
  },
  "journalencountersection.csv": {
    delimiter: ",",
    header: true,
    columns: [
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
  },
  "spell.csv": {
    delimiter: ",",
    header: true,
    columns: ["ID", "NameSubtext_lang", "Description_lang", "AuraDescription_lang"],
  },
  "spellname.csv": { delimiter: ",", header: true, columns: ["ID", "Name_lang"] },
  "spellmisc.csv": { delimiter: ",", header: true, columns: ["ID", "SpellID", "DifficultyID", "SpellIconFileDataID"] },
  "verified-listfile.csv": { delimiter: ";", header: false, columns: ["ID", "path"] },
};

export const auditRequiredColumns = {
  "journalinstance.csv": ["ButtonFileDataID", "ButtonSmallFileDataID", "LoreFileDataID"],
  "journalencountercreature.csv": ["FileDataID"],
  "creaturedisplayinfo.csv": ["PortraitTextureFileDataID"],
  "spellmisc.csv": ["DifficultyID", "SpellIconFileDataID", "SpellID"],
};

/** Parse one RFC 4180-style delimited file, including escaped quotes and quoted newlines. */
export function parseDelimited(text, delimiter, hasHeader) {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const records = [];
  let row = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        field += character;
      }
    } else if (character === '"') {
      if (field.length) throw new Error(`Unexpected quote in unquoted field near character ${index}`);
      quoted = true;
    } else if (character === delimiter) {
      row.push(field);
      field = "";
      closedQuote = false;
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      field = "";
      closedQuote = false;
      if (row.some((value) => value.length > 0)) records.push(row);
      row = [];
    } else {
      if (closedQuote) throw new Error(`Unexpected character after a closing quote near character ${index}`);
      field += character;
    }
  }
  if (quoted) throw new Error("Unterminated quoted field");
  if (field.length || row.length) {
    row.push(field);
    if (row.some((value) => value.length > 0)) records.push(row);
  }
  if (!records.length) return { headers: [], rows: [] };
  const headers = hasHeader ? records.shift().map((value) => value.trim()) : [];
  if (new Set(headers).size !== headers.length) throw new Error("Header contains duplicate column names");
  if (headers.some((header) => !header)) throw new Error("Header contains an empty column name");
  const rows = records.map((values, rowIndex) => {
    if (hasHeader && values.length < headers.length) {
      throw new Error(`Row ${rowIndex + 2} has ${values.length} fields; expected at least ${headers.length}`);
    }
    if (!hasHeader && values.length !== headers.length && values.length !== 2) {
      throw new Error(`Headerless row ${rowIndex + 1} has ${values.length} fields; expected 2`);
    }
    return hasHeader ? Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""])) : values;
  });
  return { headers, rows };
}

export function sha256(content) {
  return createHash("sha256").update(content).digest("hex");
}

export function normalizeAssetPath(path) {
  return path.trim().replaceAll("\\", "/").replace(/^\/+/, "").toLocaleLowerCase("en-US");
}

function numericId(value, label, errors, allowZero = false) {
  if (value == null || value === "") return null;
  if (!/^\d+$/.test(String(value))) {
    errors.push(`${label} is not an unsigned integer: ${value}`);
    return null;
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || (!allowZero && number === 0)) {
    errors.push(`${label} is outside the supported ID range: ${value}`);
    return null;
  }
  return number;
}

function uniqueIndex(rows, field, label, errors) {
  const result = new Map();
  for (const [index, row] of rows.entries()) {
    const id = numericId(row[field], `${label} row ${index + 1} ${field}`, errors);
    if (id == null) continue;
    if (result.has(id)) errors.push(`${label} contains duplicate ${field}=${id}`);
    else result.set(id, row);
  }
  return result;
}

/** Read-only structural and referential audit for one exported WoW data bundle. */
export function auditDataset({ manifest, datasets }) {
  const errors = [];
  const warnings = [];
  const mapRows = (name) => datasets[name]?.rows ?? [];
  for (const [name, descriptor] of Object.entries(requiredDatasets)) {
    const dataset = datasets[name];
    if (!dataset) {
      errors.push(`Required dataset is missing: ${name}`);
      continue;
    }
    if (descriptor.header) {
      for (const column of [...descriptor.columns, ...(auditRequiredColumns[name] ?? [])]) {
        if (!dataset.headers.includes(column)) errors.push(`${name} is missing required column ${column}`);
      }
    }
    const expectedRows = manifest.files?.[name]?.rowCount;
    if (expectedRows !== undefined && dataset.rows.length !== expectedRows) {
      errors.push(`${name} row count mismatch: manifest=${expectedRows}, actual=${dataset.rows.length}`);
    }
    if (dataset.delimiter !== descriptor.delimiter || dataset.hasHeader !== descriptor.header) {
      errors.push(`${name} delimiter/header mode does not match the reviewed schema`);
    }
  }

  const instances = uniqueIndex(mapRows("journalinstance.csv"), "ID", "JournalInstance", errors);
  const encounters = uniqueIndex(mapRows("journalencounter.csv"), "ID", "JournalEncounter", errors);
  const creatures = uniqueIndex(mapRows("journalencountercreature.csv"), "ID", "JournalEncounterCreature", errors);
  const displayInfos = uniqueIndex(mapRows("creaturedisplayinfo.csv"), "ID", "CreatureDisplayInfo", errors);
  const models = uniqueIndex(mapRows("creaturemodeldata.csv"), "ID", "CreatureModelData", errors);
  const sections = uniqueIndex(mapRows("journalencountersection.csv"), "ID", "JournalEncounterSection", errors);
  const spells = uniqueIndex(mapRows("spell.csv"), "ID", "Spell", errors);
  const spellNames = uniqueIndex(mapRows("spellname.csv"), "ID", "SpellName", errors);
  const spellMisc = mapRows("spellmisc.csv");
  uniqueIndex(spellMisc, "ID", "SpellMisc", errors);
  const relationChecks = {
    encounterInstance: 0,
    encounterWithoutJournalInstance: 0,
    creatureEncounter: 0,
    creatureModel: 0,
    sectionEncounter: 0,
    sectionCreatureModel: 0,
    sectionSpell: 0,
    spellName: 0,
    spellMiscSpell: 0,
  };
  for (const row of encounters.values()) {
    const instanceId = numericId(row.JournalInstanceID, `JournalEncounter ${row.ID}.JournalInstanceID`, errors, true);
    if (instanceId === 0 || instanceId == null) {
      relationChecks.encounterWithoutJournalInstance += 1;
      continue;
    }
    if (instances.has(instanceId)) relationChecks.encounterInstance += 1;
    else errors.push(`JournalEncounter ${row.ID} references missing JournalInstance ${instanceId}`);
  }
  for (const row of creatures.values()) {
    const encounterId = numericId(row.JournalEncounterID, "JournalEncounterCreature.JournalEncounterID", errors);
    if (encounterId != null && encounters.has(encounterId)) relationChecks.creatureEncounter += 1;
    else if (encounterId != null)
      errors.push(`JournalEncounterCreature ${row.ID} references missing JournalEncounter ${encounterId}`);
    const displayId = numericId(
      row.CreatureDisplayInfoID,
      "JournalEncounterCreature.CreatureDisplayInfoID",
      errors,
      true,
    );
    const display = displayId == null ? null : displayInfos.get(displayId);
    const modelId = display ? numericId(display.ModelID, `CreatureDisplayInfo ${displayId}.ModelID`, errors) : null;
    if (displayId != null && !display)
      warnings.push(`JournalEncounterCreature ${row.ID} references missing CreatureDisplayInfo ${displayId}`);
    if (modelId != null && models.has(modelId)) relationChecks.creatureModel += 1;
    else if (modelId != null)
      errors.push(`CreatureDisplayInfo ${displayId} references missing CreatureModelData ${modelId}`);
  }
  for (const row of sections.values()) {
    const encounterId = numericId(row.JournalEncounterID, "JournalEncounterSection.JournalEncounterID", errors);
    if (encounterId != null && encounters.has(encounterId)) relationChecks.sectionEncounter += 1;
    else if (encounterId != null)
      errors.push(`JournalEncounterSection ${row.ID} references missing JournalEncounter ${encounterId}`);
    const spellId = numericId(row.SpellID, "JournalEncounterSection.SpellID", errors, true);
    if (spellId == null || spellId === 0 || spells.has(spellId)) relationChecks.sectionSpell += 1;
    else errors.push(`JournalEncounterSection ${row.ID} references missing Spell ${spellId}`);
    const displayId =
      row.IconCreatureDisplayInfoID == null || String(row.IconCreatureDisplayInfoID).trim() === "0"
        ? null
        : numericId(row.IconCreatureDisplayInfoID, "JournalEncounterSection.IconCreatureDisplayInfoID", errors);
    const display = displayId == null ? null : displayInfos.get(displayId);
    const modelId = display ? numericId(display.ModelID, `CreatureDisplayInfo ${displayId}.ModelID`, errors) : null;
    if (displayId != null && !display)
      warnings.push(`JournalEncounterSection ${row.ID} references missing CreatureDisplayInfo ${displayId}`);
    if (modelId != null && models.has(modelId)) relationChecks.sectionCreatureModel += 1;
    else if (modelId != null)
      errors.push(`JournalEncounterSection ${row.ID} references missing CreatureModelData ${modelId}`);
  }
  for (const spellId of spells.keys()) {
    if (spellNames.has(spellId)) relationChecks.spellName += 1;
    else errors.push(`Spell ${spellId} has no SpellName row`);
  }
  const orphanSpellNames = [...spellNames.keys()].filter((spellId) => !spells.has(spellId));
  if (orphanSpellNames.length)
    warnings.push(`${orphanSpellNames.length} SpellName rows have no Spell row and will not be imported`);
  if (relationChecks.encounterWithoutJournalInstance) {
    warnings.push(
      `${relationChecks.encounterWithoutJournalInstance} JournalEncounter rows use no JournalInstance (0/empty sentinel); they will be retained with journal_instance_id=NULL and cannot be linked to a TTZ raid unless separately reviewed`,
    );
  }
  for (const row of spellMisc) {
    const spellId = numericId(row.SpellID, "SpellMisc.SpellID", errors, true);
    const difficultyId = numericId(row.DifficultyID, "SpellMisc.DifficultyID", errors, true);
    if (difficultyId == null) errors.push(`SpellMisc ${row.ID} has no valid DifficultyID`);
    if (spellId != null && (spellId === 0 || spells.has(spellId))) relationChecks.spellMiscSpell += 1;
    else if (spellId != null) warnings.push(`SpellMisc ${row.ID} references missing Spell ${spellId}`);
  }
  const spellDifficultyKeys = new Set();
  for (const [index, row] of spellMisc.entries()) {
    const spellId = numericId(row.SpellID, `SpellMisc row ${index + 1} SpellID`, errors, true);
    const difficultyId = numericId(row.DifficultyID, `SpellMisc row ${index + 1} DifficultyID`, errors, true);
    if (spellId == null || difficultyId == null) continue;
    const key = `${spellId}:${difficultyId}`;
    if (spellDifficultyKeys.has(key)) errors.push(`SpellMisc contains duplicate (SpellID, DifficultyID)=(${key})`);
    spellDifficultyKeys.add(key);
  }

  const listfile = new Map();
  const listfilePaths = new Set();
  const firstListfilePathId = new Map();
  for (const [index, row] of mapRows("verified-listfile.csv").entries()) {
    const id = numericId(row[0], `verified-listfile row ${index + 1} ID`, errors);
    const path = row[1]?.trim();
    if (id == null || !path) {
      if (!path) errors.push(`verified-listfile row ${index + 1} has an empty path`);
      continue;
    }
    if (listfile.has(id)) errors.push(`verified-listfile contains duplicate FileDataID ${id}`);
    const normalizedPath = normalizeAssetPath(path);
    if (listfilePaths.has(normalizedPath)) {
      warnings.push(
        `verified-listfile path ${path} is shared by FileDataID ${firstListfilePathId.get(normalizedPath)} and ${id}; keep the ID-based mapping and do not deduplicate these references`,
      );
    } else {
      firstListfilePathId.set(normalizedPath, id);
    }
    // Keep the export's original path casing; assetUrl performs only the BLP -> PNG conversion.
    listfile.set(id, path);
    listfilePaths.add(normalizedPath);
  }

  const referencedAssetIds = new Set();
  for (const row of mapRows("journalinstance.csv"))
    addReference(referencedAssetIds, row.BackgroundFileDataID, errors, "JournalInstance.BackgroundFileDataID");
  for (const row of mapRows("journalinstance.csv")) {
    for (const field of ["ButtonFileDataID", "ButtonSmallFileDataID", "LoreFileDataID"]) {
      addReference(referencedAssetIds, row[field], errors, `JournalInstance.${field}`);
    }
  }
  for (const row of mapRows("journalencountercreature.csv")) {
    addReference(referencedAssetIds, row.FileDataID, errors, "JournalEncounterCreature.FileDataID");
  }
  for (const row of mapRows("creaturedisplayinfo.csv")) {
    addReference(
      referencedAssetIds,
      row.PortraitTextureFileDataID,
      errors,
      "CreatureDisplayInfo.PortraitTextureFileDataID",
    );
  }
  for (const row of mapRows("journalencountersection.csv"))
    addReference(referencedAssetIds, row.IconFileDataID, errors, "JournalEncounterSection.IconFileDataID");
  for (const row of mapRows("spellmisc.csv")) {
    const spellId = numericId(row.SpellID, "SpellMisc.SpellID", errors, true);
    if (spellId != null && spells.has(spellId)) {
      addReference(referencedAssetIds, row.SpellIconFileDataID, errors, "SpellMisc.SpellIconFileDataID");
    }
  }
  const resolvedListfile = [...referencedAssetIds].filter((id) => listfile.has(id));
  const missingListfile = [...referencedAssetIds].filter((id) => !listfile.has(id));
  const unreferencedListfile = [...listfile.keys()].filter((id) => !referencedAssetIds.has(id));
  if (unreferencedListfile.length) {
    warnings.push(
      `${unreferencedListfile.length} ListFile entries are not referenced by the selected gameplay exports and should not be imported into business rows`,
    );
  }
  if (missingListfile.length)
    warnings.push(
      `${missingListfile.length} referenced FileDataID values are absent from verified-listfile; their asset path will remain null`,
    );
  const emptyNames = [...spellNames.values()].filter((row) => !row.Name_lang?.trim()).length;
  if (emptyNames)
    warnings.push(`${emptyNames} SpellName rows have an empty localized name and must remain excluded from search`);

  return {
    schemaVersion: 1,
    clientBuild: manifest.clientBuild,
    locale: manifest.locale,
    status: errors.length
      ? "BLOCKED"
      : missingListfile.length > 0
        ? "READY_WITH_ASSET_WARNINGS"
        : "READY_FOR_APPLY_REVIEW",
    counts: {
      journalInstances: instances.size,
      encounters: encounters.size,
      encounterCreatures: creatures.size,
      creatureModels: models.size,
      encounterSections: sections.size,
      spells: spells.size,
      spellNames: spellNames.size,
      spellMiscVariants: spellMisc.length,
      verifiedListfileEntries: listfile.size,
      unreferencedListfileEntries: unreferencedListfile.length,
      referencedAssetIds: referencedAssetIds.size,
      selectedAssetRows: referencedAssetIds.size,
      resolvedAssetIds: resolvedListfile.length,
      missingListfileIds: missingListfile.length,
    },
    relationChecks,
    errors,
    warnings,
    applyAllowed: false,
    sideEffects: { database: false, cos: false, import: false },
  };
}

function addReference(set, value, errors, label) {
  const id = numericId(value, label, errors, true);
  if (id != null && id > 0) set.add(id);
}
