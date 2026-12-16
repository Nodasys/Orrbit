import assert from "node:assert/strict";
import { test } from "node:test";
import type { InstanceBootstrapDTO, UserDTO } from "@orrbit/shared";
import type {
  InstanceConnectionSettings,
  StartupDiagnosticEvent,
} from "../../../preload/bridge-types.js";

const bootstrap: InstanceBootstrapDTO = {
  product: "orrbit",
  instanceId: "default",
  instanceName: "Orrbit",
  configured: true,
  setupAllowed: false,
  version: "0.1.3",
  compatibilityVersion: 1,
  registrationPolicy: "open",
  emailVerificationAvailable: true,
  passwordRecoveryAvailable: true,
};
const user = { id: "user", onboardingVersion: 1 } as UserDTO;
const connection: InstanceConnectionSettings = {
  schemaVersion: 2,
  activeInstanceId: "default",
  instances: [
    {
      id: "default",
      baseUrl: "https://vmi3475237.contaboserver.net",
      apiBaseUrl: "https://vmi3475237.contaboserver.net/api",
      instanceName: "Orrbit",
      // Reproduces the stale packaged-profile metadata that caused remote retry loops.
      isLocal: true,
      origin: "default",
      lastConnectedAt: null,
    },
  ],
};

let restoredSession: unknown = null;
const diagnostics: StartupDiagnosticEvent[] = [];
Object.assign(globalThis, {
  window: {
    setTimeout,
    clearTimeout,
    orrbit: {
      diagnostics: {
        logStartup: async (event: StartupDiagnosticEvent) => {
          diagnostics.push(event);
        },
      },
      instance: {
        getConnection: async () => connection,
        setConnection: async () => connection,
        add: async () => connection,
      },
      session: {
        restore: async () => restoredSession,
        updateUser: async () => undefined,
        clear: async () => undefined,
      },
    },
  },
});

const { useStartupStore } = await import("./startup.js");
const { socketManager } = await import("../lib/socket.js");

test("session restoration and rerendered initialization use one probe and no early socket", async () => {
  diagnostics.length = 0;
  restoredSession = { user, accessToken: "access", sessionId: "session" };
  let fetches = 0;
  globalThis.fetch = async (input) => {
    fetches += 1;
    const url = String(input);
    return new Response(JSON.stringify(url.endsWith("/instance/bootstrap") ? bootstrap : user), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const first = useStartupStore.getState().initialize();
  const rerender = useStartupStore.getState().initialize();
  assert.equal(first, rerender);
  await first;

  assert.equal(fetches, 2, "one bootstrap probe plus one authenticated account request");
  assert.equal(useStartupStore.getState().route, "app");
  assert.equal(useStartupStore.getState().stage, "ready");
  assert.equal(
    socketManager.currentGeneration,
    0,
    "Socket.IO starts only after the app runtime mounts",
  );
  assert.equal(
    diagnostics.filter((event) => event.endpointCategory === "instance_bootstrap").length,
    2,
    "one started and one succeeded operation event",
  );
});

test("a remote instance with stale isLocal metadata never enters the 42-second retry loop", async () => {
  diagnostics.length = 0;
  restoredSession = null;
  let probes = 0;
  globalThis.fetch = async () => {
    probes += 1;
    throw new TypeError("network unavailable");
  };

  const startedAt = Date.now();
  await useStartupStore.getState().initialize();

  // A few quick attempts, because the network is often not up yet right after boot.
  assert.equal(probes, 3);
  assert.ok(Date.now() - startedAt < 10_000);
  assert.equal(useStartupStore.getState().route, "unreachable");
  assert.equal(useStartupStore.getState().failedStage, "checking_instance");
  assert.equal(
    diagnostics.some(
      (event) =>
        event.stage === "checking_instance" &&
        event.endpointCategory === "instance_bootstrap" &&
        event.outcome === "failed",
    ),
    true,
  );
});

test("a legacy loopback instance gets one probe and a real error, never the localhost retry loop", async () => {
  // Regression for the 0.1.4 desktop failure: a localhost instance persisted
  // by an old profile must not trigger LOCAL_WAIT_ATTEMPTS retries ending in a
  // generic STARTUP_STAGE_TIMEOUT.
  diagnostics.length = 0;
  restoredSession = null;
  connection.activeInstanceId = "legacy-local";
  connection.instances = [
    {
      id: "legacy-local",
      baseUrl: "http://localhost:4000",
      apiBaseUrl: "http://localhost:4000/api",
      instanceName: null,
      isLocal: true,
      origin: "legacy",
      lastConnectedAt: null,
    },
  ];
  let probes = 0;
  globalThis.fetch = async () => {
    probes += 1;
    throw new TypeError("connection refused");
  };

  await useStartupStore.getState().initialize();

  assert.equal(probes, 1, "no repeated localhost probes for a non-explicit local instance");
  assert.equal(useStartupStore.getState().route, "unreachable");
  assert.equal(useStartupStore.getState().failedStage, "checking_instance");
  assert.notEqual(useStartupStore.getState().errorCode, "STARTUP_STAGE_TIMEOUT");
});
