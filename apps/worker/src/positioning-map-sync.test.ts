import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mapBossIdsByDungeonEncounter } from "./positioning-map-sync";

describe("RaidPlan Boss encounter matching", () => {
  it("maps the published RaidPlan encounter values to Vashnik and Lost Explorer by ID", () => {
    const result = mapBossIdsByDungeonEncounter(
      [
        { id: 3n, gameDataMapping: { encounter: { dungeonEncounterId: 3455, journalInstanceId: 1320 } } },
        { id: 4n, gameDataMapping: { encounter: { dungeonEncounterId: 3497, journalInstanceId: 1320 } } },
      ],
      1320,
    );
    assert.equal(result.get(3455), 3n);
    assert.equal(result.get(3497), 4n);
  });

  it("matches unique DungeonEncounterID values only inside the configured JournalInstance", () => {
    const result = mapBossIdsByDungeonEncounter(
      [
        { id: 3n, gameDataMapping: { encounter: { dungeonEncounterId: 3497, journalInstanceId: 1320 } } },
        { id: 4n, gameDataMapping: { encounter: { dungeonEncounterId: 3455, journalInstanceId: 1320 } } },
        { id: 5n, gameDataMapping: { encounter: { dungeonEncounterId: 3497, journalInstanceId: 1400 } } },
      ],
      1320,
    );
    assert.equal(result.get(3497), 3n);
    assert.equal(result.get(3455), 4n);
    assert.equal(result.has(1400), false);
  });

  it("does not guess when local mappings contain duplicate DungeonEncounterID values", () => {
    const result = mapBossIdsByDungeonEncounter(
      [
        { id: 3n, gameDataMapping: { encounter: { dungeonEncounterId: 3497, journalInstanceId: 1320 } } },
        { id: 4n, gameDataMapping: { encounter: { dungeonEncounterId: 3497, journalInstanceId: 1320 } } },
      ],
      1320,
    );
    assert.equal(result.has(3497), false);
  });

  it("fails closed until a raid has an explicit JournalInstance mapping", () => {
    const result = mapBossIdsByDungeonEncounter(
      [{ id: 3n, gameDataMapping: { encounter: { dungeonEncounterId: 3497, journalInstanceId: 1320 } } }],
      null,
    );
    assert.equal(result.size, 0);
  });
});
