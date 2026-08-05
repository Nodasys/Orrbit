import assert from "node:assert/strict";
import test from "node:test";
import { computeEffectivePresence } from "./presence.js";

test("computeEffectivePresence: online + idle becomes auto-away", () => {
  assert.equal(
    computeEffectivePresence({
      manualStatus: "online",
      activityState: "idle",
      isConnected: true,
    }),
    "away",
  );
});

test("computeEffectivePresence: DND stays DND while idle", () => {
  assert.equal(
    computeEffectivePresence({
      manualStatus: "do_not_disturb",
      activityState: "idle",
      isConnected: true,
    }),
    "do_not_disturb",
  );
});

test("computeEffectivePresence: invisible is offline to others", () => {
  assert.equal(
    computeEffectivePresence({
      manualStatus: "invisible",
      activityState: "active",
      isConnected: true,
    }),
    "offline",
  );
});

test("computeEffectivePresence: disconnected is offline", () => {
  assert.equal(
    computeEffectivePresence({
      manualStatus: "online",
      activityState: "active",
      isConnected: false,
    }),
    "offline",
  );
});

test("computeEffectivePresence: manual away ignores activity", () => {
  assert.equal(
    computeEffectivePresence({
      manualStatus: "away",
      activityState: "active",
      isConnected: true,
    }),
    "away",
  );
});
