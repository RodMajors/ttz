import { cp, mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoot = resolve(appRoot, "src/miniprogram");
const outputRoot = resolve(appRoot, "miniprogram");
const allowedOutput = resolve(appRoot, "miniprogram");

if (outputRoot !== allowedOutput || !outputRoot.startsWith(appRoot)) {
  throw new Error("Refusing to write Mini Program build output outside apps/miniapp/miniprogram");
}

async function copyStaticFiles(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const source = join(directory, entry.name);
    const destination = join(outputRoot, relative(sourceRoot, source));
    if (entry.isDirectory()) {
      await copyStaticFiles(source);
    } else if ([".json", ".wxml", ".wxss", ".png"].includes(extname(entry.name))) {
      await mkdir(dirname(destination), { recursive: true });
      await cp(source, destination);
    }
  }
}

await copyStaticFiles(sourceRoot);
const landscapeRoot = resolve(appRoot, "../web/public/twilight");
const assets = join(outputRoot, "assets");
await Promise.all([
  sharp(join(landscapeRoot, "firmament.webp")).resize(1536).jpeg({ quality: 90 }).toFile(join(assets, "firmament.jpg")),
  sharp(join(landscapeRoot, "aurora.webp")).resize(1024).jpeg({ quality: 88 }).toFile(join(assets, "aurora.jpg")),
  sharp(join(landscapeRoot, "eclipse.webp"))
    .resize(900)
    .png({ palette: true, quality: 97 })
    .toFile(join(assets, "eclipse.png")),
  sharp(join(landscapeRoot, "ridges.webp"))
    .resize(1280)
    .png({ palette: true, quality: 95 })
    .toFile(join(assets, "ridges.png")),
]);
for (const role of ["tank", "healer", "dps-melee", "dps-ranged"]) {
  await cp(resolve(appRoot, "../web/media/roles", `${role}.png`), join(assets, `${role}.png`));
}
const localDevAuthEnabled = process.argv.includes("--local-dev-auth");
const apiBaseUrl = process.env.MINIAPP_API_BASE_URL || "http://localhost:3001/api";
await writeFile(
  join(outputRoot, "config.js"),
  `"use strict";\nexports.API_BASE_URL = ${JSON.stringify(apiBaseUrl.replace(/\/+$/, ""))};\nexports.LOCAL_DEV_AUTH_ENABLED = ${localDevAuthEnabled};\n`,
);
console.log("Copied Mini Program pages and TTZ landscape layers to miniprogram/.");
