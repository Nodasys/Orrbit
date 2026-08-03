import assert from "node:assert/strict";
import test from "node:test";
import { shouldSuppressRemoteAudio, summarizeVoiceSenderStats } from "./voice-session-manager.js";

test("voice diagnostics summarize sender latency, loss, and video state", () => {
  assert.deepEqual(
    summarizeVoiceSenderStats([
      { packetsSent: 95, packetsLost: 5, roundTripTime: 0.04 },
      { frameWidth: 1280, frameHeight: 720, framesPerSecond: 30, roundTripTime: 0.06 },
    ]),
    {
      latencyMs: 50,
      packetLossPercent: 5,
      resolution: "1280x720",
      framesPerSecond: 30,
    },
  );
});

test("server deafen suppresses playback without changing self-deafen semantics", () => {
  assert.equal(shouldSuppressRemoteAudio(false, true, false), true);
  assert.equal(shouldSuppressRemoteAudio(false, false, false), false);
  assert.equal(shouldSuppressRemoteAudio(false, false, true), true);
});
