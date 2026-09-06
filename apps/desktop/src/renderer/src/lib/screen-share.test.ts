import assert from "node:assert/strict";
import test from "node:test";
import {
  categorizeScreenShareError,
  idleScreenSharePublishState,
  screenShareUserMessage,
} from "./screen-share.js";

test("screen share idle state is availability-empty", () => {
  const state = idleScreenSharePublishState();
  assert.equal(state.phase, "idle");
  assert.equal(state.audioAvailable, false);
  assert.equal(state.sourceId, null);
});

test("categorizes missing display sources for users", () => {
  const result = categorizeScreenShareError(new Error("SOURCE_GONE: vanished"));
  assert.equal(result.category, "source_unavailable");
  assert.equal(result.message, screenShareUserMessage("source_unavailable"));
});

test("categorizes permission denials without leaking DOMException names", () => {
  const error = new DOMException("denied", "NotAllowedError");
  const result = categorizeScreenShareError(error);
  assert.equal(result.category, "permission_denied");
  assert.equal(result.message, "Screen sharing couldn't start.");
  assert.equal(result.message.includes("DOMException"), false);
});

test("categorizes cancelled captures", () => {
  const result = categorizeScreenShareError(new Error("Operation cancelled by user"));
  assert.equal(result.category, "cancelled");
});
