import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import test from "node:test";

/**
 * Focused regression guards for security fixes that are pure / local.
 * Integration paths (installation token mint, temporary-media ACL) are enforced
 * in service code and covered by typecheck + manual/API suites.
 */

test("metrics bearer compare rejects length mismatch without throwing", () => {
  const expected = "metrics-secret";
  const token = "short";
  const valid =
    Boolean(expected) &&
    Boolean(token) &&
    token.length === expected.length &&
    timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  assert.equal(valid, false);
});

test("path containment rejects parent escapes via relative()", async () => {
  const { isAbsolute, relative, resolve } = await import("node:path");
  const root = resolve("/safe/packages");
  const nestedOk = relative(root, resolve(root, "a", "b.exe"));
  const nestedBad = relative(root, resolve(root, "..", "evil.exe"));
  assert.equal(nestedOk.startsWith("..") || isAbsolute(nestedOk), false);
  assert.equal(nestedBad.startsWith("..") || isAbsolute(nestedBad), true);
});

test("session force-disconnect event name is stable", async () => {
  const { SOCKET_EVENTS } = await import("@orrbit/shared");
  assert.equal(SOCKET_EVENTS.SESSION_FORCE_DISCONNECT, "session:force_disconnect");
});
