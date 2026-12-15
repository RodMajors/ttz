import assert from "node:assert/strict";
import test from "node:test";
import { createCosKeyIndex, createCosKeyMap } from "./wowdata-cos-key-manifest.mjs";

test("indexes lowercase ListFile paths to case-preserving COS object keys", () => {
  const mapping = createCosKeyMap({
    schemaVersion: 1,
    mappings: [
      {
        sourcePath: "interface/icons/ability_warlock_voidzone.blp",
        cosKey: "Interface/ICONS/Ability_Warlock_VoidZone.png",
      },
    ],
  });

  assert.equal(
    mapping.get("interface/icons/ability_warlock_voidzone.blp"),
    "Interface/ICONS/Ability_Warlock_VoidZone.png",
  );
});

test("rejects ambiguous case-insensitive source mappings", () => {
  assert.throws(
    () =>
      createCosKeyMap({
        schemaVersion: 1,
        mappings: [
          { sourcePath: "interface/icons/spell_fire.blp", cosKey: "Interface/Icons/Spell_Fire.png" },
          { sourcePath: "INTERFACE/ICONS/SPELL_FIRE.BLP", cosKey: "Interface/ICONS/spell_fire.png" },
        ],
      }),
    /ambiguous case-insensitive path/u,
  );
});

test("rejects keys outside Interface PNG assets or mismatched source paths", () => {
  assert.throws(
    () =>
      createCosKeyMap({
        schemaVersion: 1,
        mappings: [{ sourcePath: "interface/icons/fire.blp", cosKey: "Interface/Icons/Shadow.png" }],
      }),
    /does not match/u,
  );
  assert.throws(
    () =>
      createCosKeyMap({
        schemaVersion: 1,
        mappings: [{ sourcePath: "interface/icons/fire.blp", cosKey: "Other/Icons/Fire.png" }],
      }),
    /under Interface/u,
  );
});

test("retains exporter-reported conflicts separately instead of selecting a candidate", () => {
  const index = createCosKeyIndex({
    schemaVersion: 1,
    mappings: [],
    ambiguousMappings: [
      {
        sourcePath: "interface/icons/spell_fire.blp",
        candidates: [
          { cosKey: "Interface/Icons/Spell_Fire.png", etag: "aaa", size: 100 },
          { cosKey: "Interface/ICONS/spell_fire.png", etag: "bbb", size: 100 },
        ],
      },
    ],
  });

  assert.equal(index.mapping.size, 0);
  assert.equal(index.ambiguousPaths.has("interface/icons/spell_fire.blp"), true);
  assert.throws(
    () =>
      createCosKeyMap({
        schemaVersion: 1,
        mappings: [],
        ambiguousMappings: [
          {
            sourcePath: "interface/icons/spell_fire.blp",
            candidates: [{ cosKey: "Interface/Icons/Spell_Fire.png" }, { cosKey: "Interface/ICONS/spell_fire.png" }],
          },
        ],
      }),
    /unresolved case-insensitive path conflict/u,
  );
});
