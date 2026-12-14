import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { parseDelimited, requiredDatasets, sha256 } from "./wowdata-preflight-core.mjs";

/** Load and checksum a local export bundle without database or network access. */
export async function loadWowDataBundle({ inputDirectory, manifestName = "manifest.json" }) {
  const root = path.resolve(inputDirectory);
  const manifestPath = await resolveInside(root, manifestName);
  const manifestContent = await readFile(manifestPath);
  const manifest = JSON.parse(stripUtf8Bom(decodeUtf8(manifestContent, "manifest")));
  const metadataErrors = validateManifestMetadata(manifest);
  const datasets = {};
  const fileChecks = [];

  for (const [name, schema] of Object.entries(requiredDatasets)) {
    const entry = manifest.files?.[name];
    if (!entry) {
      metadataErrors.push(`Manifest is missing a file entry for ${name}`);
      continue;
    }
    if (!Number.isSafeInteger(entry.rowCount) || entry.rowCount < 0) {
      metadataErrors.push(`${name} manifest entry must declare a non-negative integer rowCount`);
    }
    if (typeof entry.delimiter !== "string" || typeof entry.hasHeader !== "boolean") {
      metadataErrors.push(`${name} manifest entry must explicitly declare delimiter and hasHeader`);
    }
    if (!entry.clientBuild || !entry.locale) {
      metadataErrors.push(`${name} manifest entry must explicitly declare clientBuild and locale`);
    }
    const bytes = await readFile(await resolveInside(root, entry.fileName ?? name));
    const actualSha256 = sha256(bytes);
    const hashMatches = actualSha256.toLowerCase() === String(entry.sha256 ?? "").toLowerCase();
    if (!hashMatches) metadataErrors.push(`${name} SHA-256 mismatch`);
    const delimiter = entry.delimiter ?? schema.delimiter;
    const hasHeader = entry.hasHeader ?? schema.header;
    if (delimiter !== schema.delimiter || hasHeader !== schema.header) {
      metadataErrors.push(`${name} delimiter/header declaration differs from the reviewed source format`);
    }
    if (entry.clientBuild && entry.clientBuild !== manifest.clientBuild) {
      metadataErrors.push(`${name} clientBuild differs from manifest.clientBuild`);
    }
    if (entry.locale && entry.locale !== manifest.locale)
      metadataErrors.push(`${name} locale differs from manifest.locale`);
    const dataset = parseDelimited(decodeUtf8(bytes, name), delimiter, hasHeader);
    const rowCountMatches = entry.rowCount === dataset.rows.length;
    datasets[name] = { ...dataset, delimiter, hasHeader };
    fileChecks.push({
      name,
      sha256: actualSha256,
      rowCount: dataset.rows.length,
      sha256Verified: hashMatches,
      rowCountVerified: rowCountMatches,
      verified: hashMatches && rowCountMatches,
    });
  }

  return {
    manifest,
    manifestContent,
    manifestSha256: sha256(manifestContent),
    datasets,
    metadataErrors,
    fileChecks,
  };
}

/** Verify a preserved prior bundle against its applied manifest hash without parsing CSV rows. */
export async function verifyArchivedWowDataBundle({ inputDirectory, expectedManifestSha256 }) {
  const root = path.resolve(inputDirectory);
  const manifestContent = await readFile(await resolveInside(root, "manifest.json"));
  const actualManifestSha256 = sha256(manifestContent);
  if (actualManifestSha256 !== expectedManifestSha256)
    throw new Error("Archived bundle manifest does not match the current DB run hash");
  const manifest = JSON.parse(stripUtf8Bom(decodeUtf8(manifestContent, "archived manifest")));
  if (manifest.clientBuild == null || manifest.locale == null) {
    throw new Error("Archived bundle is missing clientBuild/locale metadata");
  }
  for (const name of Object.keys(requiredDatasets)) {
    if (!manifest.files?.[name]) throw new Error(`Archived bundle manifest is missing required dataset ${name}`);
  }
  for (const [name, entry] of Object.entries(manifest.files ?? {})) {
    const actual = await sha256File(await resolveInside(root, entry.fileName ?? name));
    if (actual.toLowerCase() !== String(entry.sha256 ?? "").toLowerCase()) {
      throw new Error(`Archived prior bundle file hash mismatch: ${name}`);
    }
  }
  return { manifestSha256: actualManifestSha256, clientBuild: manifest.clientBuild, locale: manifest.locale };
}

function validateManifestMetadata(manifest) {
  const errors = [];
  if (manifest.schemaVersion !== 1) errors.push("manifest.schemaVersion must be 1");
  if (!/^[0-9A-Za-z._+-]{1,32}$/.test(manifest.clientBuild ?? ""))
    errors.push("manifest.clientBuild is missing or invalid");
  if (!/^[A-Za-z0-9_-]{2,16}$/.test(manifest.locale ?? "")) errors.push("manifest.locale is missing or invalid");
  if (!manifest.exporter?.name || !manifest.exporter?.version)
    errors.push("manifest.exporter.name/version are required");
  if (!manifest.definitionsRevision) errors.push("manifest.definitionsRevision is required");
  return errors;
}

async function resolveInside(root, relativePath) {
  if (typeof relativePath !== "string" || !relativePath.trim()) throw new Error("Manifest fileName is required");
  const canonicalRoot = await realpath(root);
  const resolved = await realpath(path.resolve(canonicalRoot, relativePath));
  const relative = path.relative(canonicalRoot, resolved);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
    throw new Error(`Input path escapes bundle directory: ${relativePath}`);
  return resolved;
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

function decodeUtf8(bytes, label) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`${label} is not valid UTF-8`);
  }
}

function stripUtf8Bom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
