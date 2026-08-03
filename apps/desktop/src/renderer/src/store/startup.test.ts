import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { InstanceBootstrapDTO } from "@orrbit/shared";
import { isLocalInstanceAddress, isLoopbackInstanceAddress } from "../lib/instance-probe.js";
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

test("derives retry locality from the URL instead of stale profile metadata", () => {
  assert.equal(isLocalInstanceAddress("https://vmi3475237.contaboserver.net"), false);
  assert.equal(isLocalInstanceAddress("http://localhost:4000"), true);
  assert.equal(isLocalInstanceAddress("http://orrbit.local:4000"), true);
  assert.equal(isLocalInstanceAddress("http://192.168.1.20:4000"), true);
});

test("loopback detection separates localhost from LAN self-hosting", () => {
  assert.equal(isLoopbackInstanceAddress("http://localhost:4000"), true);
  assert.equal(isLoopbackInstanceAddress("http://127.0.0.1:4000"), true);
  assert.equal(isLoopbackInstanceAddress("http://[::1]:4000"), true);
  assert.equal(isLoopbackInstanceAddress("http://192.168.1.20:4000"), false);
  assert.equal(isLoopbackInstanceAddress("https://vmi3475237.contaboserver.net"), false);
  assert.equal(isLoopbackInstanceAddress("not a url"), false);
});
