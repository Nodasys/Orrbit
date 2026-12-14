import { redactSensitive } from "@orrbit/shared";
import { api } from "./api.js";
import { config } from "./config.js";
import { computeBackoffDelayMs } from "./connection-backoff.js";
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
    const onResume = () => {
      logEvent("system resume");
      void this.recover("system-resume");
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

    if (this.snapshot.apiReachable) {
      this.patch({ apiReachable: false });
    }
    // Do not demote while transport is healthy — probe instead.
    if (socketManager.connectionState === "connected" && this.snapshot.sessionValid) {
      void this.probeHealth("api-network-failure");
      return;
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
    this.patch({ apiReachable: false });
    if (socketManager.connectionState !== "connected") {
      if (this.snapshot.phase === "connected" || this.snapshot.phase === "degraded") {
        this.patch({ phase: "disconnected" });
      }
      this.scheduleRetry(`probe-failed:${trigger}`);
    }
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

      await this.diagnosticOperation(
        attemptId,
        "synchronizing_messages",
        "socket_io",
        "connectionManager.runRecoveryHooks",
        "realtime_recovery",
        () => withTimeout(this.runRecoveryHooks(attemptId), SYNC_TIMEOUT_MS, "Synchronization"),
      );
      if (attemptId !== this.activeRecoveryAttemptId) return false;

      this.patch({
        phase: "connected",
        socketConnected: true,
        apiReachable: true,
        retryCount: 0,
        syncInFlight: false,
        lastSyncAt: new Date().toISOString(),
        lastError: null,
        nextRetryMs: null,
      });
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
    } catch {
      const refreshed = await api.refreshSession();
      if (!refreshed) return null;
      return api.getAccessToken();
    }
  }

  private waitForSocketConnected(attemptId: number): Promise<void> {
    if (socketManager.connectionState === "connected") return Promise.resolve();

    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        unsubscribe();
        reject(new Error("Real-time connection timed out"));
      }, SOCKET_CONNECT_TIMEOUT_MS);

      const unsubscribe = socketManager.onTransportConnected(() => {
        if (attemptId !== this.activeRecoveryAttemptId) {
          window.clearTimeout(timer);
          unsubscribe();
          reject(new Error("Stale connection attempt"));
          return;
        }
        window.clearTimeout(timer);
        unsubscribe();
        resolve();
      });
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
    const delay = computeBackoffDelayMs(nextRetryCount);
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
