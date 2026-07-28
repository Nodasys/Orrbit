import assert from "node:assert/strict";
import { test } from "node:test";
import { classifySyncSequence } from "./sync-core.js";

test("sync sequence detects duplicates, the next event, and gaps", () => {
  assert.equal(classifySyncSequence(10n, 10n), "duplicate");
  assert.equal(classifySyncSequence(10n, 9n), "duplicate");
  assert.equal(classifySyncSequence(10n, 11n), "next");
  assert.equal(classifySyncSequence(10n, 12n), "gap");
});
