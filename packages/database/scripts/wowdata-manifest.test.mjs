import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { generateWowDataManifest } from "./wowdata-manifest.mjs";
import { auditRequiredColumns, requiredDatasets, sha256 } from "./wowdata-preflight-core.mjs";

test("generates manifest hashes and data-row counts for every required CSV", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "ttz-wowdata-manifest-"));
  try {
    const expected = {};
    for (const [name, descriptor] of Object.entries(requiredDatasets)) {
      const content = descriptor.header
        ? `${[...new Set([...descriptor.columns, ...(auditRequiredColumns[name] ?? [])])].join(descriptor.delimiter)}\n${[...new Set([...descriptor.columns, ...(auditRequiredColumns[name] ?? [])])].map(() => "1").join(descriptor.delimiter)}\n`
        : "100;Interface/Icons/Test.blp\n101;Interface/Icons/Other.blp\n";
      await writeFile(path.join(directory, name), content, "utf8");
      expected[name] = { content, rows: descriptor.header ? 1 : 2 };
    }

    const result = await generateWowDataManifest({
      build: "12.1.71401",
      inputDirectory: directory,
      exporterVersion: "local-test",
      definitionsRevision: "test-rev",
    });
    const manifest = JSON.parse(await readFile(path.join(directory, "manifest.json"), "utf8"));
    assert.equal(result.fileCount, Object.keys(requiredDatasets).length);
    assert.equal(manifest.clientBuild, "12.1.71401");
    assert.equal(manifest.locale, "zhCN");
    assert.equal(manifest.exporter.version, "local-test");
    assert.equal(manifest.definitionsRevision, "test-rev");
    for (const [name, item] of Object.entries(expected)) {
      assert.equal(manifest.files[name].sha256, sha256(item.content));
      assert.equal(manifest.files[name].rowCount, item.rows);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("does not overwrite a manifest if a required CSV lacks expected columns", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "ttz-wowdata-bad-manifest-"));
  try {
    for (const [name, descriptor] of Object.entries(requiredDatasets)) {
      const content = descriptor.header ? `${descriptor.columns.join(descriptor.delimiter)}\n` : "";
      await writeFile(path.join(directory, name), content, "utf8");
    }
    await writeFile(path.join(directory, "journalinstance.csv"), "ID,Name_lang\n", "utf8");
    await writeFile(path.join(directory, "manifest.json"), "keep me", "utf8");
    await assert.rejects(
      generateWowDataManifest({ build: "12.1.71401", inputDirectory: directory }),
      /missing required columns/,
    );
    assert.equal(await readFile(path.join(directory, "manifest.json"), "utf8"), "keep me");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
