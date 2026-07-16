import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allowsDecorativeVisualWork,
  allowsMediaPlayback,
  allowsMediaPreload,
  allowsNonessentialPolling,
  isAppFocused,
  isAppOccluded,
  type AppActivityState,
} from "./app-activity.js";

const states: AppActivityState[] = [
  "active",
  "unfocused",
  "hidden",
  "minimized",
  "system-suspended",
];

describe("app activity helpers", () => {
  it("keeps messaging-friendly occlusion rules", () => {
    assert.equal(isAppOccluded("active"), false);
    assert.equal(isAppOccluded("unfocused"), false);
    assert.equal(isAppOccluded("hidden"), true);
    assert.equal(isAppOccluded("minimized"), true);
    assert.equal(isAppOccluded("system-suspended"), true);
  });

  it("limits media playback to focused use", () => {
    for (const state of states) {
      assert.equal(allowsMediaPlayback(state), state === "active");
    }
    assert.equal(isAppFocused("active"), true);
    assert.equal(allowsDecorativeVisualWork("unfocused"), false);
  });

  it("allows preload while on-screen but pauses nonessential polls when occluded", () => {
    assert.equal(allowsMediaPreload("unfocused"), true);
    assert.equal(allowsMediaPreload("minimized"), false);
    assert.equal(allowsNonessentialPolling("unfocused"), true);
    assert.equal(allowsNonessentialPolling("hidden"), false);
  });
});
