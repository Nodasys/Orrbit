import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { InstanceBootstrapDTO } from "@orrbit/shared";
import {
  canOpenLoginRoute,
  canOpenSetupRoute,
  resolveStartupRoute,
} from "./startup-routing.js";

const configuredBootstrap: InstanceBootstrapDTO = {
  product: "orrbit",
  instanceId: "default",
  instanceName: "Test Orrbit",
  configured: true,
  setupAllowed: false,
  version: "0.1.0",
  compatibilityVersion: 1,
  registrationPolicy: "open",
  emailVerificationAvailable: false,
  passwordRecoveryAvailable: false,
};

const unconfiguredBootstrap: InstanceBootstrapDTO = {
  ...configuredBootstrap,
  configured: false,
  setupAllowed: true,
  instanceName: null,
};

describe("startup routing", () => {
  test("configured instance with valid session opens app", () => {
    assert.equal(
      resolveStartupRoute({
        phase: "authenticated",
        hasActiveConnection: true,
        bootstrap: configuredBootstrap,
        authStatus: "authenticated",
        userRequestedConnect: false,
      }),
      "app",
    );
  });

  test("unconfigured instance never opens the app from a leftover session", () => {
    assert.equal(
      resolveStartupRoute({
        phase: "authenticated",
        hasActiveConnection: true,
        bootstrap: unconfiguredBootstrap,
        authStatus: "authenticated",
        userRequestedConnect: false,
      }),
      "unconfigured",
    );
  });

  test("configured instance without session opens login", () => {
    assert.equal(
      resolveStartupRoute({
        phase: "unauthenticated",
        hasActiveConnection: true,
        bootstrap: configuredBootstrap,
        authStatus: "unauthenticated",
        userRequestedConnect: false,
      }),
      "login",
    );
  });

  test("unconfigured instance opens setup choice screen", () => {
    assert.equal(
      resolveStartupRoute({
        phase: "instance_not_configured",
        hasActiveConnection: true,
        bootstrap: unconfiguredBootstrap,
        authStatus: "unauthenticated",
        userRequestedConnect: false,
      }),
      "unconfigured",
    );
  });

  test("no selected instance opens welcome/connect flow", () => {
    assert.equal(
      resolveStartupRoute({
        phase: "not_connected",
        hasActiveConnection: false,
        bootstrap: null,
        authStatus: "unauthenticated",
        userRequestedConnect: false,
      }),
      "welcome",
    );
  });

  test("unreachable instance opens recovery screen", () => {
    assert.equal(
      resolveStartupRoute({
        phase: "unreachable",
        hasActiveConnection: true,
        bootstrap: null,
        authStatus: "loading",
        userRequestedConnect: false,
      }),
      "unreachable",
    );
  });

  test("setup route blocked after installation", () => {
    assert.equal(
      canOpenSetupRoute({
        bootstrap: configuredBootstrap,
        hasActiveConnection: true,
        phase: "unauthenticated",
      }),
      false,
    );
  });

  test("login route requires configured backend", () => {
    assert.equal(
      canOpenLoginRoute({
        bootstrap: unconfiguredBootstrap,
        hasActiveConnection: true,
        phase: "instance_not_configured",
      }),
      false,
    );
  });
});
