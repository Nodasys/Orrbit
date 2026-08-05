import assert from "node:assert/strict";
import test from "node:test";
import { presenceEventForViewer } from "./emitter.js";

test("presence events conceal invisible connectivity and last-seen data", () => {
  const payload = {
    userId: "subject",
    presenceStatus: "invisible",
    isConnected: true,
    lastSeenAt: "2026-07-31T00:00:00.000Z",
    revision: 7,
  };

  assert.deepEqual(presenceEventForViewer(payload, "viewer"), {
    userId: "subject",
    presenceStatus: "offline",
    isConnected: false,
    lastSeenAt: null,
    revision: 7,
  });
  assert.deepEqual(presenceEventForViewer(payload, "subject"), payload);
});
