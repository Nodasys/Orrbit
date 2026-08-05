import assert from "node:assert/strict";
import test from "node:test";

/**
 * Pure revision-merge rules for the canonical presence store.
 * Kept free of Electron / DOM so CI can run it in Node.
 */
export function shouldApplyPresenceRevision(
  existingRevision: number | undefined,
  incomingRevision: number,
): boolean {
  if (existingRevision === undefined) return true;
  return incomingRevision >= existingRevision;
}

test("stale presence revisions are ignored", () => {
  assert.equal(shouldApplyPresenceRevision(12, 11), false);
  assert.equal(shouldApplyPresenceRevision(12, 12), true);
  assert.equal(shouldApplyPresenceRevision(12, 13), true);
  assert.equal(shouldApplyPresenceRevision(undefined, 1), true);
});

test("bootstrap revision 0 cannot overwrite live revision", () => {
  assert.equal(shouldApplyPresenceRevision(5, 0), false);
});
