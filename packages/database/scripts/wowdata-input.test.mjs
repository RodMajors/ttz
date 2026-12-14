import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveWowDataBuildDirectory, validateClientBuild } from "./wowdata-input.mjs";

test("resolves the exact build-<build>-zhCN convention under the configured root", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ttz-wowdata-root-"));
  const directory = path.join(root, "build-12.1.71401-zhCN");
  try {
    await mkdir(directory);
    assert.equal(await resolveWowDataBuildDirectory("12.1.71401", root), directory);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("requires a build identifier and configured data root instead of treating cwd as input", async () => {
  assert.throws(() => validateClientBuild("C:/some/folder"), /client build/);
  await assert.rejects(resolveWowDataBuildDirectory("12.1.71401", ""), /TTZ_WOWDATA_PATH is not configured/);
});

test("fails with an actionable error when a build folder is missing", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ttz-wowdata-empty-"));
  try {
    await assert.rejects(resolveWowDataBuildDirectory("12.1.71401", root), /build-12\.1\.71401-zhCN/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
