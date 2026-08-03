import assert from "node:assert/strict";
import test from "node:test";
import {
  conversationSecurityStatus,
  E2EE_READINESS,
  isE2eeProductionReady,
  parseConversationSecurityMode,
  SECURITY_LABELS,
} from "./security.js";

test("canonical security wording remains exact and current modes fail closed", () => {
  assert.equal(SECURITY_LABELS.TRANSPORT, "Encrypted in transit");
  assert.equal(
    SECURITY_LABELS.SERVER_READABLE,
    "Encrypted at rest — readable by the Orrbit server",
  );
  assert.equal(SECURITY_LABELS.STORAGE, "Protected by storage encryption");
  assert.equal(
    SECURITY_LABELS.E2EE_UNAVAILABLE,
    "End-to-end encryption is not currently available",
  );
  assert.equal(conversationSecurityStatus("SERVER_ENCRYPTED").endToEndEncrypted, false);
  assert.throws(() => parseConversationSecurityMode("UNKNOWN"));
  assert.throws(() => conversationSecurityStatus("UNKNOWN" as "SERVER_ENCRYPTED"));
});

test("blocked readiness gates cannot be made production-ready", () => {
  assert.equal(new Set(E2EE_READINESS.map(({ id }) => id)).size, E2EE_READINESS.length);
  assert.equal(E2EE_READINESS.find(({ id }) => id === "api_test_lifecycle")?.state, "complete");
  assert.equal(
    E2EE_READINESS.find(({ id }) => id === "windows_lock_validation")?.state,
    "in_progress",
  );
  assert.equal(E2EE_READINESS.find(({ id }) => id === "signed_windows_release")?.state, "blocked");
  assert.equal(isE2eeProductionReady(), false);
});
