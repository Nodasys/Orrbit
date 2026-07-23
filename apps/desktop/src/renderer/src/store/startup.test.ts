import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { InstanceBootstrapDTO } from "@orrbit/shared";
import { resolveDeepLinkRoute } from "../lib/startup-routing.js";

const bootstrap: InstanceBootstrapDTO = {
  product: "orrbit",
  instanceId: "default",
  instanceName: "Test Orrbit",
  configured: true,
  setupAllowed: false,
  version: "0.1.0",
  compatibilityVersion: 1,
  registrationPolicy: "open",
  emailVerificationAvailable: true,
  passwordRecoveryAvailable: true,
};

describe("startup deep-link guards", () => {
  test("opens authentication links only for configured instances", () => {
    assert.equal(
      resolveDeepLinkRoute({
        action: "reset-password",
        hasActiveConnection: true,
        bootstrap,
        currentRoute: "login",
      }),
      "recovery",
    );
  });

  test("keeps unconfigured instances in setup entry", () => {
    assert.equal(
      resolveDeepLinkRoute({
        action: "invitation",
        hasActiveConnection: true,
        bootstrap: { ...bootstrap, configured: false, setupAllowed: true },
        currentRoute: "unconfigured",
      }),
      "unconfigured",
    );
  });
});
