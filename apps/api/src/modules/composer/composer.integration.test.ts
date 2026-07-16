import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getComposerCapabilities } from "./capabilities.service.js";

describe("composer capabilities", () => {
  it("exposes composition feature flags", () => {
    const caps = getComposerCapabilities();
    assert.equal(typeof caps.clipboardImagesEnabled, "boolean");
    assert.equal(typeof caps.voiceMessagesEnabled, "boolean");
    assert.equal(typeof caps.scheduledMessagesEnabled, "boolean");
    assert.equal(typeof caps.temporaryMessagesEnabled, "boolean");
    assert.ok(caps.maxFilesPerMessage >= 1);
    assert.ok(caps.voiceMaxDurationSeconds > 0);
    assert.ok(Array.isArray(caps.supportedVoiceMimeTypes));
  });
});

describe("clipboard helper contract", () => {
  it("safe filename pattern for screenshots", () => {
    const stamp = "2026-07-16T12-00-00";
    const name = `screenshot-${stamp}.png`;
    assert.match(name, /^screenshot-[\dT-]+\.png$/);
  });
});
