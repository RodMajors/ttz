import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchVerifiedWclActor } from "./wcl-character-matching";

describe("verified WCL report actor matching", () => {
  const verifiedCharacter = {
    id: 1n,
    name: "Veliotha",
    serverName: "安苏",
    wclId: 112_574_253n,
    wclVerificationStatus: 2,
  };

  it("matches the verified character by report name and realm, not the report-local actor id or gameID", () => {
    const match = matchVerifiedWclActor({ name: "Veliotha", server: "安苏" }, [verifiedCharacter]);

    assert.equal(match?.id, 1n);
  });

  it("does not automatically map an unverified character", () => {
    assert.equal(
      matchVerifiedWclActor({ name: "Veliotha", server: "安苏" }, [{ ...verifiedCharacter, wclVerificationStatus: 1 }]),
      undefined,
    );
  });

  it("does not guess when an actor identity is ambiguous or missing its realm", () => {
    assert.equal(
      matchVerifiedWclActor({ name: "Veliotha", server: "安苏" }, [
        verifiedCharacter,
        { ...verifiedCharacter, id: 2n },
      ]),
      undefined,
    );
    assert.equal(matchVerifiedWclActor({ name: "Veliotha" }, [verifiedCharacter]), undefined);
  });
});
