import assert from "node:assert/strict";
import test from "node:test";
import { CLIENT_CAPABILITIES, E2EE_SEND_REQUIRED_CAPABILITIES } from "@orrbit/shared";
import { resolveDmSendRoute } from "./e2ee-routing.js";

test("server-readable messages use only the legacy pipeline", () => {
  assert.deepEqual(
    resolveDmSendRoute({
      securityMode: "SERVER_ENCRYPTED",
      clientCapabilities: [],
      featureEnabled: false,
      productionReady: false,
    }),
    { pipeline: "server_encrypted" },
  );
});

test("E2EE and unknown modes fail closed without a legacy route", () => {
  for (const securityMode of ["END_TO_END_ENCRYPTED", "FUTURE_UNKNOWN"]) {
    const route = resolveDmSendRoute({
      securityMode,
      clientCapabilities: [
        ...E2EE_SEND_REQUIRED_CAPABILITIES,
        CLIENT_CAPABILITIES.E2EE_PROTOCOL_V1,
      ],
      featureEnabled: true,
      productionReady: true,
      protocolId: "test-only",
      deviceDirectoryVersion: 1n,
    });
    assert.equal(route.pipeline, "blocked");
    assert.equal(route.code, "E2EE_NOT_AVAILABLE");
    assert.ok(!("legacy" in route));
  }
});

test("renderer-provided booleans cannot override server readiness or capabilities", () => {
  const untrusted = {
    securityMode: "END_TO_END_ENCRYPTED",
    clientCapabilities: [],
    featureEnabled: true,
    productionReady: false,
    rendererClaimsReady: true,
    allowLegacyFallback: true,
  };
  const route = resolveDmSendRoute(untrusted);
  assert.equal(route.pipeline, "blocked");
  assert.equal(route.code, "E2EE_NOT_AVAILABLE");
});
