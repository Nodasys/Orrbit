import { redactSensitive } from "@orrbit/shared";
import { ApiError, api } from "./api.js";
import { config } from "./config.js";
import { computeBackoffDelayMs, rateLimitDelayMs } from "./connection-backoff.js";
import { socketManager } from "./socket.js";

export type ConnectionPhase =
  | "initializing"
  | "connected"
  | "degraded"
  | "disconnected"
  | "reconnecting"
  | "authenticating"
  | "synchronizing"
  | "offline"
  | "failed";

export interface ConnectionSnapshot {
  phase: ConnectionPhase;
  apiReachable: boolean;
  socketConnected: boolean;
  sessionValid: boolean;
  retryCount: number;
  attemptId: number;
  lastConnectedAt: string | null;
  lastDisconnectReason: string | null;
  lastError: string | null;
  lastSyncAt: string | null;
  manualRecoveryInFlight: boolean;
  nextRetryMs: number | null;
  /** Soft sync in progress while transport stays connected — does not drive reconnect chrome. */
  syncInFlight: boolean;
}

type RecoveryHookOptions = { optional?: boolean };
type RecoveryHook = (() => void | Promise<void>) & { __orrbitOptional?: boolean };
type SnapshotListener = (snapshot: ConnectionSnapshot) => void;

const API_HEALTH_TIMEOUT_MS = 5_000;
const SOCKET_CONNECT_TIMEOUT_MS = 15_000;
const SYNC_TIMEOUT_MS = 20_000;
const OPTIONAL_HOOK_TIMEOUT_MS = 8_000;
/** Require several hard API failures before demoting a healthy connection. */
const API_FAILURE_THRESHOLD = 3;
const API_FAILURE_WINDOW_MS = 8_000;
/** The server drops a silent socket after ~45 s. Past this much sleep, assume it is gone. */
const SUSPEND_SOCKET_LIFETIME_MS = 30_000;
const SYNC_RETRY_DELAYS_MS = [3_000, 10_000, 30_000];
const REPROBE_DELAYS_MS = [2_000, 5_000, 10_000, 30_000];
const PROBE_TRIGGERS = new Set(["focus", "visibility", "system-resume"]);

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`${label} timed out`));
    }, timeoutMs);
    promise
      .then((value) => {
        window.clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        window.clearTimeout(timer);
        reject(error);
      });
  });
}

function logEvent(message: string, details?: Record<string, unknown>): void {
  try {
    if (!import.meta.env?.DEV) return;
  } catch {
    return;
  }
  console.info("[connection]", message, redactSensitive(details ?? {}));
}

export class ConnectionManager {
  private snapshot: ConnectionSnapshot = {
    phase: "initializing",
    apiReachable: true,
    socketConnected: false,
    sessionValid: true,
    retryCount: 0,
    attemptId: 0,
    lastConnectedAt: null,
    lastDisconnectReason: null,
    lastError: null,
    lastSyncAt: null,
    manualRecoveryInFlight: false,
    nextRetryMs: null,
    syncInFlight: false,
  };

  private listeners = new Set<SnapshotListener>();
  private recoveryHooks = new Set<RecoveryHook>();
  private retryTimer: number | null = null;
  private syncRetryTimer: number | null = null;
  private probeTimer: number | null = null;
  private failedProbes = 0;
  private started = false;
  private recoveryPromise: Promise<boolean> | null = null;
  private activeRecoveryAttemptId = 0;
  private nextDiagnosticOperationId = 0;
  private cleanupFns: Array<() => void> = [];
  private recentApiFailures: number[] = [];

  getState(): ConnectionSnapshot {
    return this.snapshot;
  }

  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  registerRecoveryHook(hook: RecoveryHook, options?: RecoveryHookOptions): () => void {
    if (options?.optional) hook.__orrbitOptional = true;
    this.recoveryHooks.add(hook);
    return () => this.recoveryHooks.delete(hook);
  }

  start(): () => void {
    if (this.started) return () => undefined;
    this.started = true;

    const onOnline = () => {
      logEvent("browser online");
      this.patch({ retryCount: 0, nextRetryMs: null });
      void this.recover("online");
    };
    const onOffline = () => {
      logEvent("browser offline");
      this.cancelRetryTimer();
      this.patch({
        phase: "offline",
        apiReachable: false,
        socketConnected: false,
        nextRetryMs: null,
        syncInFlight: false,
      });
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      logEvent("app visible");
      void this.recover("visibility");
    };
    const onFocus = () => {
      logEvent("window focus");
      void this.recover("focus");
    };
    const onResume = (event: Event) => {
      const suspendedMs = (event as CustomEvent<{ suspendedMs?: number }>).detail?.suspendedMs ?? 0;
      logEvent("system resume", { suspendedMs });
      if (suspendedMs < SUSPEND_SOCKET_LIFETIME_MS) {
        void this.recover("system-resume");
        return;
      }
      // The socket still looks connected but the server closed it during the sleep. Waiting for
      // the ping timeout would lose whatever is sent in the meantime.
      this.activeRecoveryAttemptId += 1;
      this.recoveryPromise = null;
      this.cancelRetryTimer();
      socketManager.disconnect(false);
      this.patch({ retryCount: 0, socketConnected: false });
      void this.recover("system-resume", true);
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("orrbit:system-resume", onResume);

    const unsubscribeSocketConnected = socketManager.onTransportConnected(() => {
      if (this.snapshot.phase === "offline") return;
      void this.handleTransportConnected();
    });
    const unsubscribeSocketDisconnected = socketManager.onTransportDisconnected((reason) => {
      logEvent("transport disconnected", { reason, attemptId: this.snapshot.attemptId });
      const apiReachable = this.snapshot.apiReachable;
      this.patch({
        socketConnected: false,
        syncInFlight: false,
        lastDisconnectReason: reason,
        phase: !navigator.onLine ? "offline" : apiReachable ? "degraded" : "disconnected",
      });
      if (navigator.onLine) this.scheduleRetry("transport-disconnected");
    });
    const unsubscribeSocketError = socketManager.onTransportError((message) => {
      logEvent("transport error", { message, attemptId: this.snapshot.attemptId });
      this.patch({ lastError: message, socketConnected: false });
      if (navigator.onLine) this.scheduleRetry("transport-error");
    });

    this.cleanupFns = [
      () => window.removeEventListener("online", onOnline),
      () => window.removeEventListener("offline", onOffline),
      () => document.removeEventListener("visibilitychange", onVisibility),
      () => window.removeEventListener("focus", onFocus),
      () => window.removeEventListener("orrbit:system-resume", onResume),
      unsubscribeSocketConnected,
      unsubscribeSocketDisconnected,
      unsubscribeSocketError,
    ];

    void this.recover("startup");
    return () => this.stop();
  }

  stop(): void {
    this.started = false;
    this.activeRecoveryAttemptId += 1;
    this.cancelRetryTimer();
    this.cancelBackgroundTimers();
    for (const cleanup of this.cleanupFns) cleanup();
    this.cleanupFns = [];
    this.recoveryPromise = null;
    this.recentApiFailures = [];
  }

  async recoverNow(): Promise<boolean> {
    this.activeRecoveryAttemptId += 1;
    this.recoveryPromise = null;
    this.cancelRetryTimer();
    socketManager.disconnect(false);
    this.patch({ retryCount: 0, nextRetryMs: null, manualRecoveryInFlight: true });
    try {
      return await this.recover("manual", true);
    } finally {
      this.patch({ manualRecoveryInFlight: false });
    }
  }

  async handleAuthenticated(accessToken: string): Promise<void> {
    if (!this.started || !accessToken) return;
    await this.recover("auth-token");
  }

  handleLoggedOut(): void {
    this.cancelRetryTimer();
    this.cancelBackgroundTimers();
    socketManager.disconnect();
    this.patch({
      phase: "disconnected",
      apiReachable: false,
      socketConnected: false,
      sessionValid: false,
      nextRetryMs: null,
      syncInFlight: false,
    });
  }

  notifyApiSuccess(): void {
    this.recentApiFailures = [];
    if (!this.snapshot.apiReachable) {
      this.patch({ apiReachable: true });
    }
  }

  /**
   * Soft API failure signal. Caller cancellations (AbortError) must not reach here.
   * Healthy connections require repeated hard failures before demotion.
   */
  notifyApiNetworkFailure(options?: { soft?: boolean }): void {
    if (!navigator.onLine) {
      this.patch({ phase: "offline", apiReachable: false });
      return;
    }

    const now = Date.now();
    this.recentApiFailures = this.recentApiFailures.filter(
      (stamp) => now - stamp < API_FAILURE_WINDOW_MS,
    );
    this.recentApiFailures.push(now);

    if (options?.soft || this.recentApiFailures.length < API_FAILURE_THRESHOLD) {
      if (
        this.snapshot.apiReachable &&
        this.recentApiFailures.length >= API_FAILURE_THRESHOLD - 1
      ) {
        // Keep phase calm; only flip reachability after threshold.
      }
      logEvent("api failure noted", {
        count: this.recentApiFailures.length,
        soft: Boolean(options?.soft),
        phase: this.snapshot.phase,
      });
      return;
    }

    // Do not demote while transport is healthy — probe instead.
    if (socketManager.connectionState === "connected" && this.snapshot.sessionValid) {
      void this.probeHealth("api-network-failure");
      return;
    }
    if (this.snapshot.apiReachable) {
      this.patch({ apiReachable: false });
    }
    if (this.snapshot.phase === "connected" || this.snapshot.phase === "degraded") {
      this.patch({ phase: "disconnected" });
    }
    this.scheduleRetry("api-network-failure");
  }

  private isTransportHealthy(): boolean {
    return (
      socketManager.connectionState === "connected" &&
      this.snapshot.sessionValid &&
      (this.snapshot.phase === "connected" ||
        this.snapshot.phase === "synchronizing" ||
        this.snapshot.phase === "degraded")
    );
  }

  private async recover(trigger: string, force = false): Promise<boolean> {
    if (!this.started) return false;
    if (!navigator.onLine) {
      this.patch({ phase: "offline", apiReachable: false, nextRetryMs: null, syncInFlight: false });
      return false;
    }

    if (this.recoveryPromise && !force) {
      return this.recoveryPromise;
    }

    // Focus/visibility/resume: probe in the background; never flash reconnect chrome first.
    if (!force && PROBE_TRIGGERS.has(trigger) && this.isTransportHealthy()) {
      void this.probeHealth(trigger);
      return true;
    }

    if (
      !force &&
      (this.snapshot.phase === "connected" || this.snapshot.phase === "synchronizing") &&
      socketManager.connectionState === "connected"
    ) {
      return true;
    }

    const attemptId = ++this.activeRecoveryAttemptId;
    this.recoveryPromise = this.runRecovery(attemptId, trigger).then((recovered) => {
      if (this.activeRecoveryAttemptId === attemptId) {
        this.recoveryPromise = null;
        // The retry can only be scheduled once this attempt is no longer the one in flight:
        // from inside runRecovery, scheduleRetry sees it and bails, leaving the app stuck.
        if (!recovered && this.snapshot.sessionValid !== false) {
          this.scheduleRetry("recovery-failed");
        }
      }
      return recovered;
    });
    return this.recoveryPromise;
  }

  /** Background health check that does not visually demote a healthy connection until failure is confirmed. */
  private async probeHealth(trigger: string): Promise<void> {
    logEvent("probe started", { trigger, phase: this.snapshot.phase });
    const healthy = await this.checkApiHealth();
    if (!this.started) return;
    if (healthy) {
      this.failedProbes = 0;
      this.recentApiFailures = [];
      this.patch({ apiReachable: true });
      if (
        this.snapshot.phase === "degraded" &&
        socketManager.connectionState === "connected" &&
        this.snapshot.sessionValid
      ) {
        this.patch({ phase: "connected", lastError: null, nextRetryMs: null });
      }
      return;
    }
    if (socketManager.connectionState !== "connected") {
      this.patch({ apiReachable: false });
      if (this.snapshot.phase === "connected" || this.snapshot.phase === "degraded") {
        this.patch({ phase: "disconnected" });
      }
      this.scheduleRetry(`probe-failed:${trigger}`);
      return;
    }
    // The socket is up, so one slow answer proves nothing. `apiReachable: false` blocks sending,
    // so it needs a second failure, and probing goes on until it can be lifted again.
    this.failedProbes += 1;
    if (this.failedProbes > 1) this.patch({ apiReachable: false });
    if (this.probeTimer) return;
    const delay = REPROBE_DELAYS_MS[Math.min(this.failedProbes, REPROBE_DELAYS_MS.length) - 1];
    this.probeTimer = window.setTimeout(() => {
      this.probeTimer = null;
      void this.probeHealth("re-probe");
    }, delay);
  }

  private async runRecovery(attemptId: number, trigger: string): Promise<boolean> {
    this.cancelRetryTimer();
    this.patch({
      attemptId,
      phase: "reconnecting",
      nextRetryMs: null,
      syncInFlight: false,
    });
    logEvent("recovery started", { attemptId, trigger, retryCount: this.snapshot.retryCount });

    try {
      const apiHealthy = await this.checkApiHealth();
      if (attemptId !== this.activeRecoveryAttemptId) return false;
      this.patch({ apiReachable: apiHealthy });
      if (!apiHealthy) {
        throw new Error("API unreachable");
      }

      this.patch({ phase: "authenticating" });
      const token = await this.ensureSession();
      if (attemptId !== this.activeRecoveryAttemptId) return false;
      if (!token) {
        this.patch({ phase: "failed", sessionValid: false, lastError: "Session expired" });
        return false;
      }
      this.patch({ sessionValid: true });

      await this.diagnosticOperation(
        attemptId,
        "connecting_realtime",
        "socket_io",
        "connectionManager.connectRealtime",
        "realtime_handshake",
        async () => {
          socketManager.connect(token);
          await this.waitForSocketConnected(attemptId);
        },
      );
      if (attemptId !== this.activeRecoveryAttemptId) return false;

      // Transport is up — mark connected before optional sync so UI stays calm.
      this.patch({
        phase: "connected",
        socketConnected: true,
        apiReachable: true,
        syncInFlight: true,
        lastConnectedAt: new Date().toISOString(),
        lastError: null,
        nextRetryMs: null,
      });

      await this.synchronize(attemptId, 0);
      if (attemptId !== this.activeRecoveryAttemptId) return false;
      // The socket can drop while syncing; only that makes this attempt a failure.
      if (socketManager.connectionState !== "connected") {
        throw new Error("Connection lost during synchronization");
      }
      this.patch({ retryCount: 0 });
      this.recentApiFailures = [];
      logEvent("recovery complete", { attemptId });
      return true;
    } catch (error) {
      if (attemptId !== this.activeRecoveryAttemptId) return false;
      const message = error instanceof Error ? error.message : "Recovery failed";
      logEvent("recovery failed", { attemptId, message });
      const socketUp = socketManager.connectionState === "connected";
      this.patch({
        phase: navigator.onLine
          ? socketUp || this.snapshot.apiReachable
            ? "degraded"
            : "failed"
          : "offline",
        socketConnected: socketUp,
        syncInFlight: false,
        lastError: message,
      });
      return false;
    }
  }

  /**
   * Catches up after a (re)connection. A failure here is retried on its own: tearing down a
   * working connection for it made the app reconnect in a loop, without ever catching up.
   */
  private async synchronize(attemptId: number, round: number): Promise<void> {
    if (attemptId !== this.activeRecoveryAttemptId) return;
    this.patch({ syncInFlight: true });
    let lastError: string | null = null;
    try {
      await this.diagnosticOperation(
        attemptId,
        "synchronizing_messages",
        "socket_io",
        "connectionManager.runRecoveryHooks",
        "realtime_recovery",
        () => withTimeout(this.runRecoveryHooks(attemptId), SYNC_TIMEOUT_MS, "Synchronization"),
      );
    } catch (error) {
      lastError = error instanceof Error ? error.message : "Synchronization failed";
    }
    if (attemptId !== this.activeRecoveryAttemptId) return;
    if (lastError === null) {
      this.patch({ syncInFlight: false, lastError: null, lastSyncAt: new Date().toISOString() });
      return;
    }
    logEvent("synchronization failed", { attemptId, round, lastError });
    this.patch({ syncInFlight: false, lastError });
    const delay = SYNC_RETRY_DELAYS_MS[round];
    if (delay === undefined || socketManager.connectionState !== "connected") return;
    if (this.syncRetryTimer) window.clearTimeout(this.syncRetryTimer);
    this.syncRetryTimer = window.setTimeout(() => {
      this.syncRetryTimer = null;
      void this.synchronize(attemptId, round + 1);
    }, delay);
  }

  private cancelBackgroundTimers(): void {
    if (this.syncRetryTimer) window.clearTimeout(this.syncRetryTimer);
    if (this.probeTimer) window.clearTimeout(this.probeTimer);
    this.syncRetryTimer = null;
    this.probeTimer = null;
    this.failedProbes = 0;
  }

  private async handleTransportConnected(): Promise<void> {
    if (!this.started) return;
    if (this.snapshot.phase === "connected" || this.snapshot.phase === "synchronizing") return;
    await this.recover("transport-connected");
  }

  private async checkApiHealth(): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), API_HEALTH_TIMEOUT_MS);
      const response = await fetch(`${config.apiUrl}/health`, {
        method: "GET",
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      window.clearTimeout(timer);
      return response.ok || response.status === 503;
    } catch {
      return false;
    }
  }

  private async ensureSession(): Promise<string | null> {
    const token = api.getAccessToken();
    if (!token) {
      const refreshed = await api.refreshSession();
      return refreshed ? api.getAccessToken() : null;
    }

    try {
      await withTimeout(api.me(), API_HEALTH_TIMEOUT_MS, "Session validation");
      return api.getAccessToken();
    } catch (error) {
      // Only a 401 says something about the session, and `api` has already tried to renew it.
      // Renewing on a timeout risks losing the new token, and the old one is then refused.
      if (!(error instanceof ApiError)) throw error;
      if (error.status !== 401) return api.getAccessToken();
      if (api.getAccessToken() === null) return null;
      return (await api.refreshSession()) ? api.getAccessToken() : null;
    }
  }

  private waitForSocketConnected(attemptId: number): Promise<void> {
    if (socketManager.connectionState === "connected") return Promise.resolve();

    return new Promise((resolve, reject) => {
      const cleanups: Array<() => void> = [];
      const settle = (error?: Error) => {
        window.clearTimeout(timer);
        for (const cleanup of cleanups) cleanup();
        if (error) reject(error);
        else resolve();
      };
      const timer = window.setTimeout(
        () => settle(new Error("Real-time connection timed out")),
        SOCKET_CONNECT_TIMEOUT_MS,
      );
      // A refused handshake is final: the socket does not retry by itself, so waiting for the
      // timeout only delayed the next attempt by 15 seconds.
      cleanups.push(
        socketManager.onTransportError((message) => settle(new Error(message))),
        socketManager.onTransportDisconnected((reason) =>
          settle(new Error(`Real-time connection closed: ${reason}`)),
        ),
        socketManager.onTransportConnected(() =>
          settle(
            attemptId === this.activeRecoveryAttemptId
              ? undefined
              : new Error("Stale connection attempt"),
          ),
        ),
      );
    });
  }

  private async runRecoveryHooks(attemptId: number): Promise<void> {
    for (const hook of this.recoveryHooks) {
      if (attemptId !== this.activeRecoveryAttemptId) return;
      const optional = Boolean(hook.__orrbitOptional);
      try {
        if (optional) {
          await withTimeout(Promise.resolve(hook()), OPTIONAL_HOOK_TIMEOUT_MS, "Optional sync");
        } else {
          await hook();
        }
      } catch (error) {
        if (!optional) throw error;
        logEvent("optional recovery hook failed", {
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private async diagnosticOperation(
    attemptId: number,
    stage: "connecting_realtime" | "synchronizing_messages",
    transport: "socket_io",
    callSite: string,
    endpointCategory: string,
    work: () => Promise<void>,
  ): Promise<void> {
    const operationId = ++this.nextDiagnosticOperationId;
    const startedAt = performance.now();
    const destinationHostname = (() => {
      try {
        return new URL(config.socketUrl).hostname;
      } catch {
        return undefined;
      }
    })();
    const log = (
      outcome: "started" | "succeeded" | "failed" | "timed_out",
      errorCategory?: string,
    ) =>
      void window.orrbit.diagnostics.logStartup({
        process: "renderer",
        stage,
        outcome,
        durationMs: outcome === "started" ? 0 : performance.now() - startedAt,
        errorCategory,
        attemptId,
        operationId,
        callSite,
        transport,
        destinationHostname,
        endpointCategory,
      });
    log("started");
    try {
      await work();
      log("succeeded");
    } catch (error) {
      const timedOut = error instanceof Error && error.message.toLowerCase().includes("timed out");
      log(timedOut ? "timed_out" : "failed", timedOut ? "STARTUP_STAGE_TIMEOUT" : "STARTUP_FAILED");
      throw error;
    }
  }

  private scheduleRetry(reason: string): void {
    if (!this.started || !navigator.onLine) return;
    if (this.retryTimer) return;
    if (this.recoveryPromise) return;

    const nextRetryCount = this.snapshot.retryCount + 1;
    const delay =
      rateLimitDelayMs(this.snapshot.lastError) ?? computeBackoffDelayMs(nextRetryCount);
    logEvent("retry scheduled", { reason, delay, nextRetryCount });
    // Stay in degraded/disconnected while waiting — do not flash "reconnecting" during backoff.
    const waitingPhase =
      this.snapshot.phase === "offline"
        ? "offline"
        : this.snapshot.phase === "failed"
          ? "failed"
          : this.snapshot.apiReachable || socketManager.connectionState === "connected"
            ? "degraded"
            : "disconnected";
    this.patch({
      retryCount: nextRetryCount,
      phase: waitingPhase,
      nextRetryMs: delay,
    });

    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      void this.recover("scheduled-retry");
    }, delay);
  }

  private cancelRetryTimer(): void {
    if (this.retryTimer) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.patch({ nextRetryMs: null });
  }

  private patch(partial: Partial<ConnectionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...partial };
    for (const listener of this.listeners) listener(this.snapshot);
  }
}

export const connectionManager = new ConnectionManager();

/** Exported for focused regression tests. */
export function shouldIgnoreApiFailureForConnection(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}
