import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeatureFlagSnapshotDTO } from "@orrbit/shared";
import { isFeatureSnapshotUsable } from "./feature-flags-core.js";

const now = Date.parse("2026-07-28T12:00:00.000Z");
const snapshot: FeatureFlagSnapshotDTO = {
  revision: "one",
  issuedAt: "2026-07-28T11:59:00.000Z",
  expiresAt: "2026-07-28T12:05:00.000Z",
  flags: { voiceCalls: false },
  reasons: { voiceCalls: "kill_switch" },
  requiredCapabilities: {},
};

test("authenticated feature snapshots expire to safe defaults", () => {
  assert.equal(isFeatureSnapshotUsable(snapshot, now), true);
  assert.equal(isFeatureSnapshotUsable(snapshot, Date.parse(snapshot.expiresAt)), false);
  assert.equal(
    isFeatureSnapshotUsable({ ...snapshot, issuedAt: "invalid" }, now),
    false,
  );
});
