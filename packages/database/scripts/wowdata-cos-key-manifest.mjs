import { normalizeAssetPath } from "./wowdata-preflight-core.mjs";

const COS_PREFIX = "Interface/";

/** Validate an exported COS inventory and index source BLP paths to exact case-preserving PNG object keys. */
export function createCosKeyIndex(manifest) {
  if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.mappings)) {
    throw new Error("Unsupported COS key manifest; expected schemaVersion 1 with a mappings array");
  }

  const mapping = new Map();
  const ambiguousPaths = new Set();
  for (const [index, entry] of manifest.mappings.entries()) {
    const { sourcePath, cosKey } = validateEntry(entry, `mapping ${index + 1}`);
    if (ambiguousPaths.has(sourcePath)) {
      throw new Error(`COS key manifest path appears in both mappings and ambiguousMappings: ${sourcePath}`);
    }

    const priorKey = mapping.get(sourcePath);
    if (priorKey && priorKey !== cosKey) {
      throw new Error(`COS key manifest contains an ambiguous case-insensitive path: ${sourcePath}`);
    }
    mapping.set(sourcePath, cosKey);
  }

  if (manifest.ambiguousMappings != null && !Array.isArray(manifest.ambiguousMappings)) {
    throw new Error("COS key manifest ambiguousMappings must be an array when present");
  }
  for (const [index, entry] of (manifest.ambiguousMappings ?? []).entries()) {
    const sourcePath = typeof entry?.sourcePath === "string" ? normalizeAssetPath(entry.sourcePath) : "";
    if (!sourcePath || sourcePath.split("/").some((part) => part === "." || part === "..")) {
      throw new Error(`COS key manifest ambiguous mapping ${index + 1} has an invalid sourcePath`);
    }
    if (mapping.has(sourcePath) || ambiguousPaths.has(sourcePath)) {
      throw new Error(`COS key manifest contains a duplicate or mapped ambiguous path: ${sourcePath}`);
    }
    if (!Array.isArray(entry.candidates) || entry.candidates.length < 2) {
      throw new Error(`COS key manifest ambiguous mapping ${index + 1} must contain at least two candidates`);
    }
    for (const candidate of entry.candidates) {
      const validated = validateEntry({ sourcePath, cosKey: candidate?.cosKey }, `ambiguous mapping ${index + 1}`);
      if (validated.sourcePath !== sourcePath) {
        throw new Error(`COS key manifest ambiguous candidate does not match ${sourcePath}`);
      }
    }
    ambiguousPaths.add(sourcePath);
  }

  if (!mapping.size && !ambiguousPaths.size) throw new Error("COS key manifest contains no Interface PNG mappings");
  return { mapping, ambiguousPaths };
}

/** Validate a conflict-free manifest and return its direct BLP-to-PNG map. */
export function createCosKeyMap(manifest) {
  const index = createCosKeyIndex(manifest);
  if (index.ambiguousPaths.size) {
    throw new Error(
      `COS key manifest contains ${index.ambiguousPaths.size} unresolved case-insensitive path conflict(s)`,
    );
  }
  return index.mapping;
}

function validateEntry(entry, label) {
  const sourcePath = typeof entry?.sourcePath === "string" ? normalizeAssetPath(entry.sourcePath) : "";
  const cosKey = typeof entry?.cosKey === "string" ? entry.cosKey.trim().replaceAll("\\", "/") : "";
  if (!sourcePath || !cosKey) throw new Error(`COS key manifest ${label} is missing sourcePath or cosKey`);
  if (sourcePath.split("/").some((part) => part === "." || part === "..")) {
    throw new Error(`COS key manifest sourcePath contains an unsafe path segment: ${sourcePath}`);
  }
  if (!/^Interface\//iu.test(cosKey) || !/\.png$/iu.test(cosKey)) {
    throw new Error(`COS key must be a PNG object under Interface/: ${cosKey}`);
  }
  if (cosKey.split("/").some((part) => part === "." || part === "..")) {
    throw new Error(`COS key contains an unsafe path segment: ${cosKey}`);
  }
  const relativeKey = cosKey.slice(COS_PREFIX.length).replace(/\.png$/iu, ".blp");
  const expectedSourcePath = normalizeAssetPath(`${COS_PREFIX}${relativeKey}`);
  if (sourcePath !== expectedSourcePath) {
    throw new Error(`COS key manifest mapping path does not match the object key: ${sourcePath} -> ${cosKey}`);
  }
  return { sourcePath, cosKey };
}
