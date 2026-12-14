import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadWowDataBundle } from "./wowdata-bundle.mjs";
import { resolveWowDataBuildDirectory } from "./wowdata-input.mjs";
import { auditDataset } from "./wowdata-preflight-core.mjs";

/** Run the read-only export audit CLI. It never imports into MySQL or contacts COS. */
async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }
  if (!args.input) throw new Error("Missing required --input <client-build>, for example --input 12.1.71401");
  const bundleDirectory = await resolveWowDataBuildDirectory(args.input);
  const bundle = await loadWowDataBundle({ inputDirectory: bundleDirectory });
  if (bundle.manifest.clientBuild !== args.input) {
    throw new Error(`Manifest build ${bundle.manifest.clientBuild} does not match requested build ${args.input}`);
  }
  const report = auditDataset({
    manifest: bundle.manifest,
    datasets: bundle.datasets,
  });
  report.errors.unshift(...bundle.metadataErrors);
  report.status = report.errors.length ? "BLOCKED" : report.status;
  report.manifestSha256 = bundle.manifestSha256;
  report.fileChecks = bundle.fileChecks;
  report.applyAllowed = false;
  report.sideEffects = { database: false, cos: false, import: false };

  const output = `${JSON.stringify(report, null, 2)}\n`;
  if (args.report) await writeFile(path.resolve(args.report), output, "utf8");
  process.stdout.write(output);
  if (report.errors.length) process.exitCode = 1;
}

function parseArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--help" || value === "-h") result.help = true;
    else if (["--input", "--report"].includes(value)) {
      const next = argv[index + 1];
      if (!next || next.startsWith("--")) throw new Error(`Missing value after ${value}`);
      result[{ "--input": "input", "--report": "report" }[value]] = next;
      index += 1;
    } else throw new Error(`Unknown argument: ${value}`);
  }
  return result;
}

function printHelp() {
  process.stdout.write(
    [
      "Usage: pnpm --filter @ttz/database wowdata:preflight -- --input <client-build> [options]",
      "  --input <build>         Client build; resolves $TTZ_WOWDATA_PATH/build-<build>-zhCN",
      "  --report <file>         Optional JSON report output path",
      "  --help                  Show this help",
      "",
      "This is a read-only preflight. It never writes to MySQL and never calls COS.",
      "Raid/Boss mappings are maintained in database tables after importing the Journal data.",
    ].join("\n"),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  });
}
