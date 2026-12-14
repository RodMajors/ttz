import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveWowDataBuildDirectory, validateClientBuild } from "./wowdata-input.mjs";
import { auditRequiredColumns, parseDelimited, requiredDatasets, sha256 } from "./wowdata-preflight-core.mjs";

/** Generate a content manifest for one exported build without accessing MySQL or COS. */
export async function generateWowDataManifest({ build, inputDirectory, exporterVersion, definitionsRevision }) {
  const clientBuild = validateClientBuild(build);
  const directory = inputDirectory ?? (await resolveWowDataBuildDirectory(clientBuild));
  const files = {};
  for (const [name, descriptor] of Object.entries(requiredDatasets)) {
    const bytes = await readFile(path.join(directory, name));
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const parsed = parseDelimited(text, descriptor.delimiter, descriptor.header);
    if (descriptor.header) {
      const expectedColumns = [...new Set([...descriptor.columns, ...(auditRequiredColumns[name] ?? [])])];
      const missingColumns = expectedColumns.filter((column) => !parsed.headers.includes(column));
      if (missingColumns.length) {
        throw new Error(`${name} is missing required columns: ${missingColumns.join(", ")}`);
      }
    }
    files[name] = {
      fileName: name,
      sha256: sha256(bytes),
      rowCount: parsed.rows.length,
      delimiter: descriptor.delimiter,
      hasHeader: descriptor.header,
      clientBuild,
      locale: "zhCN",
    };
  }

  const manifest = {
    schemaVersion: 1,
    clientBuild,
    locale: "zhCN",
    exporter: {
      name: "wow-tools-local",
      version: exporterVersion?.trim() || "not-recorded",
    },
    definitionsRevision: definitionsRevision?.trim() || "not-recorded",
    files,
  };
  const destination = path.join(directory, "manifest.json");
  await writeFile(destination, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return {
    manifestPath: destination,
    fileCount: Object.keys(files).length,
    totalRows: Object.values(files).reduce((total, file) => total + file.rowCount, 0),
    provenanceComplete: manifest.exporter.version !== "not-recorded" && manifest.definitionsRevision !== "not-recorded",
  };
}

function parseArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (key === "--help" || key === "-h") result.help = true;
    else if (["--input", "--exporter-version", "--definitions-revision"].includes(key)) {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`Missing value after ${key}`);
      result[
        {
          "--input": "build",
          "--exporter-version": "exporterVersion",
          "--definitions-revision": "definitionsRevision",
        }[key]
      ] = value;
      index += 1;
    } else throw new Error(`Unknown argument: ${key}`);
  }
  return result;
}

function printHelp() {
  process.stdout.write(
    [
      "Usage: pnpm --filter @ttz/database wowdata:manifest -- --input <client-build>",
      "  --input <build>                 Client build; resolves $TTZ_WOWDATA_PATH/build-<build>-zhCN",
      "  --exporter-version <version>   Optional exporter version for provenance",
      "  --definitions-revision <rev>   Optional wow-tools-local DBD revision/commit",
      "",
      "Generates manifest.json from the required CSV files; never connects to MySQL or COS.",
    ].join("\n"),
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) return printHelp();
  if (!args.build) throw new Error("Missing required --input <client-build>");
  const result = await generateWowDataManifest({
    build: args.build,
    exporterVersion: args.exporterVersion ?? process.env.TTZ_WOWDATA_EXPORTER_VERSION,
    definitionsRevision: args.definitionsRevision ?? process.env.TTZ_WOWDATA_DEFINITIONS_REVISION,
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (!result.provenanceComplete) {
    process.stderr.write(
      "Warning: exporter version/DBD definitions revision were not supplied; manifest records not-recorded for those provenance fields.\n",
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  });
}
