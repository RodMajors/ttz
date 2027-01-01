import { build } from "esbuild";

await build({
  entryPoints: ["dist/main.js"],
  outfile: "dist/server.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node26",
  packages: "external",
  alias: {
    "@ttz/contracts/positioning": "../../packages/contracts/src/positioning.ts",
    "@ttz/contracts/positioning-map-sync": "../../packages/contracts/src/positioning-map-sync.ts",
    "@ttz/warcraft-logs": "../../packages/warcraft-logs/src/index.ts",
    "@ttz/time": "../../packages/time/src/index.ts",
    "date-fns": "../../packages/time/node_modules/date-fns",
    "@date-fns/tz": "../../packages/time/node_modules/@date-fns/tz",
    "@ttz/config": "../../packages/config/src/index.ts",
    "@ttz/contracts": "../../packages/contracts/src/index.ts",
    "@ttz/database": "../../packages/database/src/index.ts",
  },
});
