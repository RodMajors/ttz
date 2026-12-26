import { createHash } from "node:crypto";
import { readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "../generated/client/index.js";
import {
  applyWowDataAssetRefresh,
  applyWowDataPlan,
  assertApplyConfirmation,
  validateLocalApplyTarget,
} from "./wowdata-apply.mjs";
import { loadWowDataBundle, verifyArchivedWowDataBundle } from "./wowdata-bundle.mjs";
import { buildWowDataImportPlan } from "./wowdata-import-plan.mjs";
import { resolveWowDataBuildDirectory } from "./wowdata-input.mjs";
import { auditDataset } from "./wowdata-preflight-core.mjs";

/** Build the deterministic projection and, only when explicitly requested, apply the reviewed plan. */
async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) return printHelp();
  const startedAt = Date.now();
  const progress = ({ phase, entityType, completed, total, deleted }) => {
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    const entity = entityType ? ` ${entityType}` : "";
    const count = total != null ? ` ${completed}/${total}` : "";
    const removed = deleted != null ? `（删除 ${deleted} 行）` : "";
    process.stderr.write(`[wowdata +${elapsed}s] ${phase}${entity}${count}${removed}\n`);
  };
  if (args.apply) {
    if (process.env.NODE_ENV === "production")
      throw new Error("Refusing to run this local importer in NODE_ENV=production");
    if (!args.confirmPlanSha256 || !args.expectedDatabase) {
      throw new Error("--apply requires both --confirm-plan-sha256 and --expected-database ttz");
    }
  }
  if (!args.input) throw new Error("Missing required --input <client-build>, for example --input 12.1.71401");
  if (args.assetRefreshOnly && args.reconcileFullBuild) {
    throw new Error("--asset-refresh-only cannot be combined with --reconcile-full-build");
  }
  if (args.assetRefreshOnly && args.retainCurrentBuild) {
    throw new Error("--asset-refresh-only does not accept --retain-current-build");
  }
  if (!args.cosKeyManifest) {
    throw new Error(
      "Missing required --cos-key-manifest <file>; export the current COS object inventory with ttz-wowdata-importer first",
    );
  }
  const cosKeyManifestBytes = await readFile(path.resolve(args.cosKeyManifest));
  let cosKeyManifest;
  try {
    cosKeyManifest = JSON.parse(cosKeyManifestBytes.toString("utf8"));
  } catch (error) {
    throw new Error(
      `Could not parse COS key manifest ${args.cosKeyManifest}: ${error instanceof Error ? error.message : error}`,
    );
  }
  const cosKeyManifestSha256 = createHash("sha256").update(cosKeyManifestBytes).digest("hex");
  if (args.apply) progress({ phase: `读取并校验 ${args.input} 资料包` });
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
  report.fileChecks = bundle.fileChecks;
  if (args.apply) progress({ phase: "重新生成导入计划以核对审核文件" });
  const plan = buildWowDataImportPlan({
    manifest: bundle.manifest,
    datasets: bundle.datasets,
    auditReport: report,
    manifestSha256: bundle.manifestSha256,
    cosKeyManifest,
    cosKeyManifestSha256,
  });
  if (!args.apply) {
    if (args.output) await assertOutputOutsideBundle(bundleDirectory, args.output);
    if (args.output) {
      const reviewArtifact = {
        reviewSchemaVersion: 1,
        operation: args.assetRefreshOnly ? "ASSET_KEY_REFRESH" : "FULL_IMPORT",
        report,
        plan: planSummary(plan),
        preview: planPreview(plan),
        persistence: { attempted: false, allowedByThisCommand: false },
      };
      await writeFile(path.resolve(args.output), `${JSON.stringify(reviewArtifact, null, 2)}\n`, "utf8");
      args.reviewFileSha256 = hashReviewedPlan(reviewArtifact);
    }
    process.stdout.write(
      `${JSON.stringify(
        {
          reportStatus: report.status,
          reportErrors: report.errors.length,
          operation: args.assetRefreshOnly ? "ASSET_KEY_REFRESH" : "FULL_IMPORT",
          plan: planSummary(plan),
          preview: planPreview(plan),
          reviewFileSha256: args.reviewFileSha256 ?? null,
          fullPlanPath: args.output ?? null,
          persistenceAttempted: false,
        },
        null,
        2,
      )}\n`,
    );
    if (!plan.applyEligible) process.exitCode = 1;
    return;
  }

  if (!args.planInput) throw new Error("--apply requires the reviewed full plan file via --plan-input");
  const reviewedPlan = JSON.parse((await readFile(path.resolve(args.planInput))).toString("utf8"));
  if (reviewedPlan.reviewSchemaVersion !== 1) throw new Error("Unsupported reviewed import plan schema version");
  const operation = args.assetRefreshOnly ? "ASSET_KEY_REFRESH" : "FULL_IMPORT";
  if (reviewedPlan.operation !== operation) {
    throw new Error(
      `Reviewed operation ${reviewedPlan.operation ?? "(missing)"} does not match requested ${operation}`,
    );
  }
  const reviewedPlanSha256 = hashReviewedPlan(reviewedPlan);
  if (reviewedPlanSha256 !== args.confirmPlanSha256?.toLowerCase()) {
    throw new Error("--confirm-plan-sha256 must equal the hash of the exact reviewed plan file");
  }
  if (reviewedPlan.plan?.importRowsSha256 !== plan.importRowsSha256) {
    throw new Error("The incoming build projection differs from the reviewed import plan");
  }
  if (reviewedPlan.plan?.planSha256 !== plan.planSha256) {
    throw new Error("The rebuilt plan metadata differs from the reviewed plan file");
  }
  if (stableJson(reviewedPlan.report) !== stableJson(report)) {
    throw new Error("The rebuilt preflight report differs from the report that was reviewed");
  }
  if (stableJson(reviewedPlan.preview) !== stableJson(planPreview(plan))) {
    throw new Error("The rebuilt human-readable plan preview differs from the reviewed plan file");
  }
  assertApplyConfirmation(plan, { ...args, assetRefreshOnly: args.assetRefreshOnly, reviewedPlanSha256 });
  validateLocalApplyTarget(process.env.DATABASE_URL, args.expectedDatabase);
  if (args.assetRefreshOnly) {
    const prisma = new PrismaClient();
    try {
      const result = await applyWowDataAssetRefresh(prisma, plan, {
        onProgress: ({ entityType, completed, total }) =>
          progress({ phase: "仅刷新 COS key", entityType, completed, total }),
      });
      process.stdout.write(`${JSON.stringify({ assetKeysRefreshed: true, operation, result }, null, 2)}\n`);
    } finally {
      await prisma.$disconnect();
    }
    return;
  }

  const currentBundlePath = args.retainCurrentBuild
    ? await resolveWowDataBuildDirectory(args.retainCurrentBuild)
    : null;
  const prisma = new PrismaClient();
  try {
    progress({ phase: "检查本机数据库和当前资料版本；事务提交前其他连接看不到新数据" });
    const schemaRows = await prisma.$queryRawUnsafe(
      "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('game_data_sync_runs', 'game_data_import_staging_rows')",
    );
    if (schemaRows.length !== 2)
      throw new Error("The additive game data migration is not fully applied; apply is refused");
    const current = await prisma.gameDataSyncRun.findFirst({
      where: { currentDatasetSlot: 1, isCurrent: true },
      select: { id: true, manifestSha256: true, summary: true },
    });
    if (!current) {
      const priorApplied = await prisma.gameDataSyncRun.findFirst({
        where: { status: "APPLIED" },
        select: { id: true },
      });
      if (priorApplied) {
        throw new Error(
          "An applied game-data run exists without a current pointer; reconcile the DB state manually before importing",
        );
      }
    }
    if (current) {
      const sameSourceBundle = current.manifestSha256 === bundle.manifestSha256;
      if (!args.retainCurrentBuild && !sameSourceBundle) {
        throw new Error(
          "A current dataset exists; supply --retain-current-build <build> to verify its archived source bundle before replacing it",
        );
      }
      if (args.retainCurrentBuild || sameSourceBundle) {
        await verifyArchivedWowDataBundle({
          inputDirectory: currentBundlePath ?? bundleDirectory,
          expectedManifestSha256: current.manifestSha256,
        });
      }
    }
    const result = await applyWowDataPlan(prisma, plan, {
      expectedCurrentRunId: current?.id.toString() ?? null,
      expectedCurrentManifestSha256: current?.manifestSha256 ?? null,
      recomputedRowsSha256: plan.importRowsSha256,
      onProgress: progress,
    });
    process.stdout.write(
      `${JSON.stringify(
        {
          applied: true,
          result,
          planSha256: plan.planSha256,
          rollbackBundleRetained: Boolean(current),
          unclassifiedSpellCount: plan.sourceCounts.unclassifiedSpellsIncluded,
          manuallyClassifiedSpellRowsPreserved: result.manuallyClassifiedSpellRowsPreserved,
        },
        null,
        2,
      )}\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

function planSummary(plan) {
  return {
    clientBuild: plan.clientBuild,
    locale: plan.locale,
    manifestSha256: plan.manifestSha256,
    cosKeyManifestSha256: plan.cosKeyManifestSha256,
    planSha256: plan.planSha256,
    planIdentity: plan.planIdentity,
    maxStagedPayloadBytes: plan.maxStagedPayloadBytes,
    importRowsSha256: plan.importRowsSha256,
    rowCounts: plan.rowCounts,
    sourceCounts: plan.sourceCounts,
    applyEligible: plan.applyEligible,
    blockedReasons: plan.blockedReasons,
    projectionErrors: plan.projectionErrors,
    warnings: plan.warnings,
  };
}

function planPreview(plan) {
  const sample = (name, project) => (plan.rows[name] ?? []).slice(0, 10).map(project);
  const spellCounts = (plan.rows.spells ?? []).reduce((result, row) => {
    result[row.sourceType] = (result[row.sourceType] ?? 0) + 1;
    return result;
  }, {});
  return {
    spellSourceCounts: spellCounts,
    journalInstances: sample("journalInstances", (row) => ({
      journalInstanceId: row.journalInstanceId,
      name: row.name,
      backgroundAssetKey: row.backgroundAssetKey,
    })),
    encounters: sample("encounters", (row) => ({
      journalEncounterId: row.journalEncounterId,
      journalInstanceId: row.journalInstanceId,
      dungeonEncounterId: row.dungeonEncounterId,
      name: row.name,
    })),
    creatures: sample("encounterCreatures", (row) => ({
      journalEncounterCreatureId: row.journalEncounterCreatureId,
      journalEncounterId: row.journalEncounterId,
      name: row.name,
      modelId: row.modelId,
      gifAssetKey: row.gifAssetKey,
    })),
    mechanics: sample("encounterSections", (row) => ({
      journalEncounterSectionId: row.journalEncounterSectionId,
      journalEncounterId: row.journalEncounterId,
      sourceType: row.sourceType,
      title: row.title,
      iconCreatureDisplayInfoId: row.iconCreatureDisplayInfoId,
      modelId: row.modelId,
      gifAssetKey: row.gifAssetKey,
      spellId: row.spellId,
      iconAssetKey: row.iconAssetKey,
    })),
    spells: sample("spells", (row) => ({
      spellId: row.spellId,
      name: row.name,
      sourceType: row.sourceType,
      isSearchable: row.isSearchable,
      iconAssetKey: row.iconAssetKey,
    })),
  };
}

function hashReviewedPlan(reviewedPlan) {
  const canonical = stableJson({
    reviewSchemaVersion: reviewedPlan.reviewSchemaVersion,
    operation: reviewedPlan.operation,
    report: reviewedPlan.report,
    plan: reviewedPlan.plan,
    preview: reviewedPlan.preview,
    persistence: reviewedPlan.persistence,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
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

async function assertOutputOutsideBundle(inputDirectory, outputFile) {
  const root = await realpath(path.resolve(inputDirectory));
  const targetPath = path.resolve(outputFile);
  let target;
  try {
    target = await realpath(targetPath);
  } catch {
    target = path.resolve(await realpath(path.dirname(targetPath)), path.basename(targetPath));
  }
  const relative = path.relative(root, target);
  if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))) {
    throw new Error("--output must resolve outside the input bundle directory to avoid overwriting source files");
  }
}

function parseArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (key === "--help" || key === "-h") result.help = true;
    else if (key === "--apply") result.apply = true;
    else if (key === "--reconcile-full-build") result.reconcileFullBuild = true;
    else if (key === "--asset-refresh-only") result.assetRefreshOnly = true;
    else if (
      [
        "--input",
        "--cos-key-manifest",
        "--output",
        "--plan-input",
        "--confirm-plan-sha256",
        "--expected-database",
        "--retain-current-build",
      ].includes(key)
    ) {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error(`Missing value after ${key}`);
      result[
        {
          "--input": "input",
          "--cos-key-manifest": "cosKeyManifest",
          "--output": "output",
          "--plan-input": "planInput",
          "--confirm-plan-sha256": "confirmPlanSha256",
          "--expected-database": "expectedDatabase",
          "--retain-current-build": "retainCurrentBuild",
        }[key]
      ] = value;
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${key}`);
    }
  }
  return result;
}

function printHelp() {
  process.stdout.write(
    [
      "Usage: pnpm --filter @ttz/database wowdata:plan -- --input <client-build> --cos-key-manifest <file> [--output <plan.json>]",
      "  --input <build>         Client build; resolves $TTZ_WOWDATA_PATH/build-<build>-zhCN",
      "  --cos-key-manifest <file> Required COS object listing exported by ttz-wowdata-importer",
      "  --output <file>         Optional review artifact output; contains summary and sampled rows, not the full bundle",
      "  --plan-input <file>     Required on --apply; exact previously reviewed summary/preview artifact",
      "  --apply                 Apply the exact reviewed plan to local MySQL (never contacts COS)",
      "  --asset-refresh-only    Safely update only existing image object keys for the current exact build/locale",
      "  --reconcile-full-build  Confirm pruning stale rows for this complete build/locale bundle",
      "  --confirm-plan-sha256   Required exact reviewFileSha256 confirmation when applying",
      "  --expected-database     Required explicit database name; only 'ttz' is accepted",
      "  --retain-current-build Required when replacing current data; verifies that build's archived source hashes",
      "",
      "Without --apply, this command only creates a deterministic plan and has no side effects.",
      "Apply requires loopback MySQL, an applied additive migration, and an exact plan hash.",
      "Full import also requires --reconcile-full-build; --asset-refresh-only forbids full-build reconciliation and updates no game source rows.",
      "Raid/Boss mappings are maintained in the database and are not generated from the export bundle.",
      "Asset paths resolve verified-listfile IDs to the exact case-preserving COS PNG key in the reviewed key manifest.",
      "The apply transaction stages and validates a full reviewed bundle, reconciles stale rows only in protected build/locale scope, then atomically changes current; it never calls COS.",
    ].join("\n"),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  });
}
