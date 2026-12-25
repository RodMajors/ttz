import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migrationUrl = new URL(
  "../prisma/migrations/20261224180000_repair_venom_abyss_boss_encounters/migration.sql",
  import.meta.url,
);

test("Venom Abyss Boss mappings follow RaidPlan DungeonEncounterID rather than ordinal", async () => {
  const migration = await readFile(migrationUrl, "utf8");
  assert.match(migration, /source_path` = 'wow\.midnight\.venomabyss'/);
  assert.match(migration, /wcl_id` IN \(3455, 3497\)/);
  assert.match(migration, /encounter\.`dungeon_encounter_id` = repair\.`dungeon_encounter_id`/);
  assert.match(migration, /03\.vashnik' THEN 3455/);
  assert.match(migration, /04\.lostexplorers' THEN 3497/);
  assert.match(migration, /UPDATE `positioning_map_versions`/);
  assert.doesNotMatch(migration, /boss_strategy_items|raid_progress_plans|raid_boss_progress/);
});
