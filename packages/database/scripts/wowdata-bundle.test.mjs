import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadWowDataBundle, verifyArchivedWowDataBundle } from "./wowdata-bundle.mjs";
import { requiredDatasets, sha256 } from "./wowdata-preflight-core.mjs";

test("verifies a retained prior bundle by run hash and every source file hash", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "ttz-prior-wowdata-"));
  try {
    const files = {};
    for (const [name, descriptor] of Object.entries(requiredDatasets)) {
      const csv = descriptor.header
        ? `${descriptor.columns.join(descriptor.delimiter)}\n`
        : "1;Interface/Icons/Test.blp\n";
      await writeFile(path.join(directory, name), csv);
      files[name] = {
        fileName: name,
        sha256: sha256(csv),
        rowCount: 0,
        delimiter: descriptor.delimiter,
        hasHeader: descriptor.header,
        clientBuild: "12.0.1.12345",
        locale: "zhCN",
      };
    }
    const manifest = {
      schemaVersion: 1,
      clientBuild: "12.0.1.12345",
      locale: "zhCN",
      exporter: { name: "wow-tools-local", version: "test" },
      definitionsRevision: "test",
      files,
    };
    const manifestText = `${JSON.stringify(manifest)}\n`;
    await writeFile(path.join(directory, "manifest.json"), manifestText);

    const verified = await verifyArchivedWowDataBundle({
      inputDirectory: directory,
      expectedManifestSha256: sha256(manifestText),
    });
    assert.equal(verified.clientBuild, manifest.clientBuild);

    await writeFile(path.join(directory, "journalinstance.csv"), "changed\n");
    await assert.rejects(
      verifyArchivedWowDataBundle({ inputDirectory: directory, expectedManifestSha256: sha256(manifestText) }),
      /file hash mismatch/,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("rejects a malformed UTF-8 manifest instead of silently replacing source bytes", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "ttz-invalid-utf8-bundle-"));
  try {
    await writeFile(path.join(directory, "manifest.json"), Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0xff, 0x7d]));
    await assert.rejects(loadWowDataBundle({ inputDirectory: directory }), /manifest is not valid UTF-8/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
