import assert from "node:assert/strict";
import test from "node:test";
import { boundedNumber, safeVideoQuality } from "./machine-settings-voice-core.js";

test("voice settings preserve valid zero values and clamp unsafe values", () => {
  assert.equal(boundedNumber(0, 0.8, 0, 1), 0);
  assert.equal(boundedNumber(2, 0.8, 0, 1), 1);
  assert.equal(boundedNumber(-1, 0.8, 0, 1), 0);
  assert.equal(boundedNumber("invalid", 0.8, 0, 1), 0.8);
});

test("data saver remains a valid camera quality", () => {
  assert.equal(safeVideoQuality("data-saver"), "data-saver");
  assert.equal(safeVideoQuality("unsafe"), "auto");
});
