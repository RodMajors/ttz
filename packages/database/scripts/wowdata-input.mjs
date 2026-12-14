import { realpath } from "node:fs/promises";
import path from "node:path";

const BUILD_PATTERN = /^[0-9A-Za-z._+-]{1,32}$/;

/** Resolve a client build to its convention-based zhCN export directory. */
export async function resolveWowDataBuildDirectory(build, root = process.env.TTZ_WOWDATA_PATH) {
  if (!BUILD_PATTERN.test(String(build ?? ""))) {
    throw new Error("--input must be a client build such as 12.1.71401 (not a directory path)");
  }
  if (typeof root !== "string" || !root.trim()) {
    throw new Error("TTZ_WOWDATA_PATH is not configured; set it in packages/database/.env");
  }

  let canonicalRoot;
  try {
    canonicalRoot = await realpath(path.resolve(root));
  } catch {
    throw new Error(`TTZ_WOWDATA_PATH does not exist: ${path.resolve(root)}`);
  }
  const expectedName = `build-${build}-zhCN`;
  let bundleDirectory;
  try {
    bundleDirectory = await realpath(path.join(canonicalRoot, expectedName));
  } catch {
    throw new Error(`WoW data build directory not found: ${path.join(canonicalRoot, expectedName)}`);
  }
  const relative = path.relative(canonicalRoot, bundleDirectory);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error("Resolved WoW data build directory escapes TTZ_WOWDATA_PATH");
  }
  return bundleDirectory;
}

export function validateClientBuild(build) {
  if (!BUILD_PATTERN.test(String(build ?? ""))) {
    throw new Error("--input must be a client build such as 12.1.71401 (not a directory path)");
  }
  return String(build);
}
