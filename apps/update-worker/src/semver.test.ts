import assert from "node:assert/strict";
import { test } from "node:test";
import { compareSemVerStrings, isNewerVersion } from "@orrbit/shared";

test("isNewerVersion detects newer patch release", () => {
  assert.equal(isNewerVersion("0.1.1", "0.1.0"), true);
  assert.equal(isNewerVersion("0.1.0", "0.1.1"), false);
});

test("compareSemVerStrings orders versions", () => {
  assert.equal(compareSemVerStrings("0.2.0", "0.1.9"), 1);
  assert.equal(compareSemVerStrings("0.1.0", "0.1.0"), 0);
});
