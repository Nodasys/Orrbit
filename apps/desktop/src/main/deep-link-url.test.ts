import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { findDeepLink, parseOrrbitDeepLink } from "./deep-link-url.js";

describe("Orrbit deep links", () => {
  test("accepts allowlisted actions with opaque tokens", () => {
    assert.deepEqual(
      parseOrrbitDeepLink("orrbit://reset-password?token=abcdefghijklmnop"),
      { action: "reset-password", token: "abcdefghijklmnop" },
    );
  });

  test("rejects unknown actions, unsafe protocols and malformed tokens", () => {
    assert.equal(parseOrrbitDeepLink("orrbit://open?token=abcdefghijklmnop"), null);
    assert.equal(
      parseOrrbitDeepLink("https://example.com/reset?token=abcdefghijklmnop"),
      null,
    );
    assert.equal(parseOrrbitDeepLink("orrbit://invitation?token=../../secret"), null);
  });

  test("finds a protocol argument without trusting other command-line values", () => {
    assert.deepEqual(
      findDeepLink([
        "--flag",
        "orrbit://invitation?token=ABCDEFGHIJKLMNOPQRSTUVWXYZ",
      ]),
      { action: "invitation", token: "ABCDEFGHIJKLMNOPQRSTUVWXYZ" },
    );
  });
});
