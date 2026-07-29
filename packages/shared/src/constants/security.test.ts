import assert from "node:assert/strict";
import test from "node:test";
import {
  SECURITY_LABELS,
  conversationSecurityStatus,
  isE2eeProductionReady,
  parseConversationSecurityMode,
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
  assert.equal(
    conversationSecurityStatus("SERVER_ENCRYPTED").endToEndEncrypted,
    false,
  );
  assert.throws(() => parseConversationSecurityMode("UNKNOWN"));
  assert.throws(() =>
    conversationSecurityStatus("UNKNOWN" as "SERVER_ENCRYPTED"),
  );
});

test("blocked readiness gates cannot be made production-ready", () => {
  assert.equal(isE2eeProductionReady(), false);
});
