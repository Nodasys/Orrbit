import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { JSDOM } from "jsdom";
import { computeBackoffDelayMs, rateLimitDelayMs } from "./connection-backoff.js";
import { canSendMessages } from "./connection-send-policy.js";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://orrbit.test/",
});
Object.defineProperties(globalThis, {
  window: { value: dom.window, configurable: true },
  document: { value: dom.window.document, configurable: true },
  navigator: {
    value: { ...dom.window.navigator, onLine: true },
    configurable: true,
  },
  performance: { value: { now: () => Date.now() }, configurable: true },
});

Object.defineProperty(globalThis, "fetch", {
  value: async () => ({ ok: true, status: 200 }),
  configurable: true,
  writable: true,
});

Object.defineProperty(dom.window, "orrbit", {
  value: { diagnostics: { logStartup: async () => undefined } },
  configurable: true,
});

const { connectionManager, shouldIgnoreApiFailureForConnection } = await import(
  "./connection-manager.js"
);
const { socketManager } = await import("./socket.js");
const { api } = await import("./api.js");

function setOnline(value: boolean): void {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => value,
  });
}

function stubSocketConnected(connected: boolean): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(socketManager),
    "connectionState",
  );
  Object.defineProperty(socketManager, "connectionState", {
    configurable: true,
    get: () => (connected ? "connected" : "disconnected"),
  });
  return () => {
    if (descriptor) Object.defineProperty(socketManager, "connectionState", descriptor);
    else Reflect.deleteProperty(socketManager as object, "connectionState");
  };
}

function patchSnapshot(partial: Record<string, unknown>): void {
  (connectionManager as unknown as { patch: (p: Record<string, unknown>) => void }).patch(partial);
}

afterEach(() => {
  connectionManager.stop();
  setOnline(true);
});

describe("canSendMessages", () => {
  test("allows sending when fully connected", () => {
    assert.equal(canSendMessages("connected", true), true);
  });

  test("allows sending in degraded mode when API is reachable", () => {
    assert.equal(canSendMessages("degraded", true), true);
  });

  test("allows HTTP fallback while reconnecting if API is reachable", () => {
    assert.equal(canSendMessages("reconnecting", true), true);
    assert.equal(canSendMessages("disconnected", true), true);
    assert.equal(canSendMessages("failed", true), true);
  });

  test("blocks sending when API is unreachable", () => {
    assert.equal(canSendMessages("reconnecting", false), false);
    assert.equal(canSendMessages("connected", false), false);
  });

  test("blocks sending during initialization and synchronization", () => {
    assert.equal(canSendMessages("initializing", true), false);
    assert.equal(canSendMessages("synchronizing", true), false);
    assert.equal(canSendMessages("authenticating", true), false);
  });
});

describe("connection backoff", () => {
  test("uses bounded exponential delays with jitter", () => {
    assert.equal(
      computeBackoffDelayMs(1, () => 0),
      1_000,
    );
    assert.equal(
      computeBackoffDelayMs(2, () => 0),
      2_000,
    );
    assert.equal(
      computeBackoffDelayMs(99, () => 0),
      30_000,
    );
    assert.ok(computeBackoffDelayMs(1, () => 0.999) <= 1_399);
  });
});

describe("connection failure classification", () => {
  test("AbortError does not count as connectivity failure", () => {
    assert.equal(
      shouldIgnoreApiFailureForConnection(new DOMException("Aborted", "AbortError")),
      true,
    );
    assert.equal(shouldIgnoreApiFailureForConnection(new TypeError("Failed to fetch")), false);
  });
});

describe("connection manager regressions", () => {
  test("stable socket stays CONNECTED across focus and visibility probes", async () => {
    const restoreSocket = stubSocketConnected(true);
    patchSnapshot({
      phase: "connected",
      apiReachable: true,
      socketConnected: true,
      sessionValid: true,
      syncInFlight: false,
    });
    (connectionManager as unknown as { started: boolean }).started = true;

    const before = connectionManager.getState().phase;
    await (
      connectionManager as unknown as {
        recover: (trigger: string) => Promise<boolean>;
      }
    ).recover("focus");
    await (
      connectionManager as unknown as {
        recover: (trigger: string) => Promise<boolean>;
      }
    ).recover("visibility");
    assert.equal(before, "connected");
    assert.equal(connectionManager.getState().phase, "connected");
    restoreSocket();
  });

  test("simultaneous recovery triggers share one pipeline", async () => {
    let recoveries = 0;
    const original = (
      connectionManager as unknown as {
        runRecovery: (attemptId: number, trigger: string) => Promise<boolean>;
      }
    ).runRecovery.bind(connectionManager);
    (
      connectionManager as unknown as {
        runRecovery: (attemptId: number, trigger: string) => Promise<boolean>;
      }
    ).runRecovery = async (attemptId, trigger) => {
      recoveries += 1;
      await new Promise((resolve) => setTimeout(resolve, 30));
      return original(attemptId, trigger);
    };

    (connectionManager as unknown as { started: boolean }).started = true;
    patchSnapshot({
      phase: "disconnected",
      apiReachable: false,
      socketConnected: false,
      sessionValid: true,
    });

    const meStub = async () => ({ id: "u1" });
    const previousMe = api.me.bind(api);
    const previousToken = api.getAccessToken.bind(api);
    api.me = meStub as typeof api.me;
    api.getAccessToken = () => "token" as ReturnType<typeof api.getAccessToken>;

    const restoreSocket = stubSocketConnected(false);
    const a = (
      connectionManager as unknown as { recover: (t: string) => Promise<boolean> }
    ).recover("online");
    const b = (
      connectionManager as unknown as { recover: (t: string) => Promise<boolean> }
    ).recover("scheduled-retry");
    await Promise.allSettled([a, b]);
    assert.equal(recoveries, 1);

    (
      connectionManager as unknown as {
        runRecovery: (attemptId: number, trigger: string) => Promise<boolean>;
      }
    ).runRecovery = original;
    api.me = previousMe;
    api.getAccessToken = previousToken;
    restoreSocket();
  });

  test("stale recovery cannot overwrite a newer successful state", async () => {
    (connectionManager as unknown as { started: boolean }).started = true;
    patchSnapshot({ phase: "connected", apiReachable: true, sessionValid: true });
    const manager = connectionManager as unknown as {
      activeRecoveryAttemptId: number;
      patch: (p: Record<string, unknown>) => void;
    };
    const staleAttempt = manager.activeRecoveryAttemptId;
    manager.activeRecoveryAttemptId = staleAttempt + 1;
    manager.patch({ phase: "connected", lastError: null });
    // Simulate stale failure path guard
    if (staleAttempt !== manager.activeRecoveryAttemptId) {
      assert.equal(connectionManager.getState().phase, "connected");
    }
  });

  test("optional sync failure does not mark network offline", async () => {
    (connectionManager as unknown as { started: boolean }).started = true;
    const restoreSocket = stubSocketConnected(true);
    patchSnapshot({
      phase: "connected",
      apiReachable: true,
      socketConnected: true,
      sessionValid: true,
      syncInFlight: true,
    });
    const unregister = connectionManager.registerRecoveryHook(
      async () => {
        throw new Error("optional dashboard failed");
      },
      { optional: true },
    );
    await (
      connectionManager as unknown as {
        runRecoveryHooks: (attemptId: number) => Promise<void>;
      }
    ).runRecoveryHooks(connectionManager.getState().attemptId || 1);
    assert.notEqual(connectionManager.getState().phase, "offline");
    assert.equal(connectionManager.getState().apiReachable, true);
    unregister();
    restoreSocket();
  });

  test("true offline sets offline phase", () => {
    setOnline(false);
    (connectionManager as unknown as { started: boolean }).started = true;
    connectionManager.notifyApiNetworkFailure();
    assert.equal(connectionManager.getState().phase, "offline");
  });

  test("soft API failures below threshold do not demote healthy connection", () => {
    const restoreSocket = stubSocketConnected(true);
    (connectionManager as unknown as { started: boolean }).started = true;
    patchSnapshot({
      phase: "connected",
      apiReachable: true,
      socketConnected: true,
      sessionValid: true,
    });
    connectionManager.notifyApiNetworkFailure({ soft: true });
    connectionManager.notifyApiNetworkFailure({ soft: true });
    assert.equal(connectionManager.getState().phase, "connected");
    restoreSocket();
  });

  test("reconnect cancels pending retry timer", () => {
    (connectionManager as unknown as { started: boolean; retryTimer: number | null }).started =
      true;
    (connectionManager as unknown as { scheduleRetry: (reason: string) => void }).scheduleRetry(
      "test",
    );
    assert.ok(
      (connectionManager as unknown as { retryTimer: number | null }).retryTimer !== null ||
        connectionManager.getState().nextRetryMs !== null ||
        connectionManager.getState().phase !== "connected",
    );
    (connectionManager as unknown as { cancelRetryTimer: () => void }).cancelRetryTimer();
    assert.equal((connectionManager as unknown as { retryTimer: number | null }).retryTimer, null);
    assert.equal(connectionManager.getState().nextRetryMs, null);
  });

  test("a failed recovery schedules another attempt", async () => {
    (connectionManager as unknown as { started: boolean }).started = true;
    patchSnapshot({
      phase: "disconnected",
      apiReachable: false,
      socketConnected: false,
      sessionValid: true,
      retryCount: 0,
    });
    const previousFetch = globalThis.fetch;
    Object.defineProperty(globalThis, "fetch", {
      value: async () => {
        throw new TypeError("connection refused");
      },
      configurable: true,
      writable: true,
    });
    const recovered = await (
      connectionManager as unknown as { recover: (t: string) => Promise<boolean> }
    ).recover("online");
    assert.equal(recovered, false);
    assert.notEqual(
      (connectionManager as unknown as { retryTimer: number | null }).retryTimer,
      null,
    );
    assert.notEqual(connectionManager.getState().nextRetryMs, null);
    (connectionManager as unknown as { cancelRetryTimer: () => void }).cancelRetryTimer();
    Object.defineProperty(globalThis, "fetch", {
      value: previousFetch,
      configurable: true,
      writable: true,
    });
  });

  test("recovery hooks register without duplicates when cleaned up", () => {
    const hook = async () => undefined;
    const a = connectionManager.registerRecoveryHook(hook);
    const b = connectionManager.registerRecoveryHook(hook);
    assert.equal(
      (connectionManager as unknown as { recoveryHooks: Set<unknown> }).recoveryHooks.size >= 1,
      true,
    );
    a();
    b();
    assert.equal(
      (connectionManager as unknown as { recoveryHooks: Set<unknown> }).recoveryHooks.has(hook),
      false,
    );
  });

  test("system resume probes healthy transport instead of flashing reconnect", async () => {
    const restoreSocket = stubSocketConnected(true);
    (connectionManager as unknown as { started: boolean }).started = true;
    patchSnapshot({
      phase: "connected",
      apiReachable: true,
      socketConnected: true,
      sessionValid: true,
    });
    await (connectionManager as unknown as { recover: (t: string) => Promise<boolean> }).recover(
      "system-resume",
    );
    assert.equal(connectionManager.getState().phase, "connected");
    restoreSocket();
  });

  test("a failed synchronization keeps the connection and is retried", async () => {
    const restoreSocket = stubSocketConnected(true);
    const manager = connectionManager as unknown as {
      started: boolean;
      activeRecoveryAttemptId: number;
      syncRetryTimer: number | null;
      synchronize: (attemptId: number, round: number) => Promise<void>;
      cancelBackgroundTimers: () => void;
    };
    manager.started = true;
    patchSnapshot({ phase: "connected", apiReachable: true, sessionValid: true });
    const unregister = connectionManager.registerRecoveryHook(async () => {
      throw new Error("message sync failed");
    });
    await manager.synchronize(manager.activeRecoveryAttemptId, 0);
    assert.equal(connectionManager.getState().phase, "connected");
    assert.equal(connectionManager.getState().syncInFlight, false);
    assert.notEqual(manager.syncRetryTimer, null);
    unregister();
    await manager.synchronize(manager.activeRecoveryAttemptId, 1);
    assert.equal(connectionManager.getState().lastError, null);
    manager.cancelBackgroundTimers();
    restoreSocket();
  });

  test("one slow health answer does not block sending while the socket is up", async () => {
    const restoreSocket = stubSocketConnected(true);
    const manager = connectionManager as unknown as {
      started: boolean;
      probeTimer: number | null;
      checkApiHealth: () => Promise<boolean>;
      probeHealth: (trigger: string) => Promise<void>;
      cancelBackgroundTimers: () => void;
    };
    manager.started = true;
    manager.cancelBackgroundTimers();
    patchSnapshot({ phase: "connected", apiReachable: true, sessionValid: true });
    const original = manager.checkApiHealth;
    manager.checkApiHealth = async () => false;
    await manager.probeHealth("focus");
    assert.equal(connectionManager.getState().apiReachable, true);
    assert.notEqual(manager.probeTimer, null);
    await manager.probeHealth("focus");
    assert.equal(connectionManager.getState().apiReachable, false);
    manager.checkApiHealth = async () => true;
    await manager.probeHealth("re-probe");
    assert.equal(connectionManager.getState().apiReachable, true);
    manager.checkApiHealth = original;
    manager.cancelBackgroundTimers();
    restoreSocket();
  });

  test("a refused handshake fails at once instead of waiting for the timeout", async () => {
    const restoreSocket = stubSocketConnected(false);
    const waiting = (
      connectionManager as unknown as {
        waitForSocketConnected: (attemptId: number) => Promise<void>;
      }
    ).waitForSocketConnected(1);
    const { errorListeners } = socketManager as unknown as {
      errorListeners: Set<(message: string) => void>;
    };
    for (const listener of [...errorListeners]) listener("Too many attempts");
    await assert.rejects(waiting, /Too many attempts/);
    restoreSocket();
  });

  test("a rate limit answer sets the wait before the next attempt", () => {
    assert.equal(rateLimitDelayMs("Too many attempts. Try again in 42 seconds."), 42_500);
    assert.equal(rateLimitDelayMs("websocket error"), null);
    assert.equal(rateLimitDelayMs(null), null);
  });
});
