import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { directParticipantKey } from "@orrbit/shared";
import { denyAdminBypass } from "./dm-access.js";

describe("dm access invariants", () => {
  test("admin bypass helper is a documented no-op", () => {
    assert.doesNotThrow(() => denyAdminBypass());
  });

  test("direct participant key prevents duplicates across order", () => {
    const u1 = "11111111-1111-1111-1111-111111111111";
    const u2 = "22222222-2222-2222-2222-222222222222";
    assert.equal(directParticipantKey(u1, u2), `${u1}:${u2}`);
    assert.equal(directParticipantKey(u2, u1), `${u1}:${u2}`);
  });
});
