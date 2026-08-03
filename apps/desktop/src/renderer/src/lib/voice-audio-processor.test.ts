import assert from "node:assert/strict";
import test from "node:test";
import { manualVoiceThreshold, voiceGateOpen } from "./voice-audio-processor.js";

test("voice sensitivity and release gate remain bounded", () => {
  assert.ok(manualVoiceThreshold(1) < manualVoiceThreshold(0));
  assert.equal(manualVoiceThreshold(-1), manualVoiceThreshold(0));
  assert.equal(manualVoiceThreshold(2), manualVoiceThreshold(1));
  assert.equal(voiceGateOpen(1_219, 1_000), true);
  assert.equal(voiceGateOpen(1_220, 1_000), false);
});
