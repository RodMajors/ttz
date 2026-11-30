import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sourceRoot = join(import.meta.dirname, "..");

async function collectControllerFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return collectControllerFiles(path);
      return entry.isFile() && entry.name.endsWith(".controller.ts") ? [path] : [];
    }),
  );
  return nested.flat();
}

describe("HTTP adapter architecture", () => {
  it("keeps business controllers independent from Prisma", async () => {
    const files = await collectControllerFiles(sourceRoot);
    const sources = await Promise.all(
      files
        .filter((file) => !file.endsWith("health.controller.ts"))
        .map(async (file) => ({
          file,
          source: await readFile(file, "utf8"),
        })),
    );
    const violations = sources
      .filter(({ source }) => /PrismaService|@ttz\/database/.test(source))
      .map(({ file }) => file);
    expect(violations).toEqual([]);
  });
});
