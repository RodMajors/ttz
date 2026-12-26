export type EncounterCreatureRow = {
  id: number;
  journalEncounterId: number;
  name: string;
  description: string | null;
  orderIndex: number;
  creatureDisplayInfoId: number | null;
  modelId: number | null;
  gifAssetKey: string | null;
  model: { modelFileDataId: number | null } | null;
};

export type EncounterSectionCreatureRow = {
  id: number;
  journalEncounterId: number;
  sourceType: number;
  title: string | null;
  bodyText: string | null;
  orderIndex: number;
  iconCreatureDisplayInfoId: number | null;
  modelId: number | null;
  gifAssetKey: string | null;
  model: { modelFileDataId: number | null } | null;
};

export type MergedEncounterCreature = {
  id: number;
  source: "CREATURE" | "SECTION";
  journalEncounterId: number;
  name: string;
  description: string | null;
  orderIndex: number;
  iconCreatureDisplayInfoId: number | null;
  modelId: number | null;
  modelFileDataId: number | null;
  gifAssetKey: string | null;
  creatureIds: number[];
  sectionIds: number[];
};

const compareRows = (left: { orderIndex: number; id: number }, right: { orderIndex: number; id: number }) =>
  left.orderIndex - right.orderIndex || left.id - right.id;

const creatureKey = (encounterId: number, name: string, modelId: number | null) =>
  `${encounterId}\u0000${name.trim()}\u0000${modelId ?? ""}`;

const sectionKey = (encounterId: number, title: string | null, displayInfoId: number | null) =>
  `${encounterId}\u0000${title?.trim() ?? ""}\u0000${displayInfoId ?? ""}`;

export function mergeEncounterCreatureAssets(
  creatureRows: EncounterCreatureRow[],
  sectionRows: EncounterSectionCreatureRow[],
): MergedEncounterCreature[] {
  const creatureGroups = new Map<string, EncounterCreatureRow[]>();
  for (const row of [...creatureRows].sort(compareRows)) {
    const key = creatureKey(row.journalEncounterId, row.name, row.modelId);
    const group = creatureGroups.get(key) ?? [];
    group.push(row);
    creatureGroups.set(key, group);
  }

  const mergedByCreatureKey = new Map<string, MergedEncounterCreature>();
  for (const [key, rows] of creatureGroups) {
    const representative = rows[0];
    mergedByCreatureKey.set(key, {
      id: representative.id,
      source: "CREATURE",
      journalEncounterId: representative.journalEncounterId,
      name: representative.name,
      description: representative.description,
      orderIndex: representative.orderIndex,
      iconCreatureDisplayInfoId: representative.creatureDisplayInfoId ?? null,
      modelId: representative.modelId,
      modelFileDataId: representative.model?.modelFileDataId ?? null,
      gifAssetKey: rows.find((row) => row.gifAssetKey)?.gifAssetKey ?? null,
      creatureIds: rows.map((row) => row.id),
      sectionIds: [],
    });
  }

  const sectionGroups = new Map<string, EncounterSectionCreatureRow[]>();
  for (const row of sectionRows.filter((section) => section.sourceType === 1).sort(compareRows)) {
    const key = sectionKey(row.journalEncounterId, row.title, row.iconCreatureDisplayInfoId);
    const group = sectionGroups.get(key) ?? [];
    group.push(row);
    sectionGroups.set(key, group);
  }

  const sectionOnly: MergedEncounterCreature[] = [];
  for (const rows of sectionGroups.values()) {
    const representative = rows[0];
    const name = representative.title?.trim() || "未命名生物";
    const identityKey = creatureKey(representative.journalEncounterId, name, representative.modelId);
    const matchingCreature = representative.modelId == null ? null : mergedByCreatureKey.get(identityKey);
    if (matchingCreature) {
      matchingCreature.sectionIds.push(...rows.map((row) => row.id));
      matchingCreature.orderIndex = Math.min(matchingCreature.orderIndex, representative.orderIndex);
      matchingCreature.gifAssetKey ??= rows.find((row) => row.gifAssetKey)?.gifAssetKey ?? null;
      continue;
    }

    sectionOnly.push({
      id: representative.id,
      source: "SECTION",
      journalEncounterId: representative.journalEncounterId,
      name,
      description: representative.bodyText,
      orderIndex: representative.orderIndex,
      iconCreatureDisplayInfoId: representative.iconCreatureDisplayInfoId,
      modelId: representative.modelId,
      modelFileDataId: representative.model?.modelFileDataId ?? null,
      gifAssetKey: rows.find((row) => row.gifAssetKey)?.gifAssetKey ?? null,
      creatureIds: [],
      sectionIds: rows.map((row) => row.id),
    });
  }

  return [...mergedByCreatureKey.values(), ...sectionOnly].sort(
    (left, right) => Number(left.source === "SECTION") - Number(right.source === "SECTION") || compareRows(left, right),
  );
}

export function findMergedEncounterCreature(
  assets: MergedEncounterCreature[],
  source: "CREATURE" | "SECTION",
  id: number,
) {
  return assets.find((asset) => asset.source === source && asset.id === id);
}
