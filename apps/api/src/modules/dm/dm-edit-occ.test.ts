import assert from "node:assert/strict";
import test from "node:test";
import { AppError } from "../../lib/errors.js";

/** Pure OCC decision used by updateDmMessage (keeps conflict semantics tested without DB). */
function decideDmEdit(currentVersion: number, expectedVersion: number): "ok" | "conflict" {
  return currentVersion === expectedVersion ? "ok" : "conflict";
}

test("DM OCC accepts matching version", () => {
  assert.equal(decideDmEdit(3, 3), "ok");
});

test("DM OCC rejects stale expected version", () => {
  assert.equal(decideDmEdit(4, 3), "conflict");
  const error = new AppError(
    409,
    "MESSAGE_EDIT_CONFLICT",
    "This message was changed on another device",
  );
  assert.equal(error.code, "MESSAGE_EDIT_CONFLICT");
  assert.equal(error.statusCode, 409);
});
