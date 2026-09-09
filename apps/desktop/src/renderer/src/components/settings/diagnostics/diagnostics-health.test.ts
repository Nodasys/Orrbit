import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DesktopUpdateStatus,
  DiagnosticsSnapshot,
} from "../../../../../preload/bridge-types.js";
import type { ConnectionSnapshot } from "../../../lib/connection-manager.js";
import { buildDiagnosticsHealth, connectionPhaseLabelKey } from "./diagnostics-health.js";

const emptyMessages = {
  queued: 0,
  sending: 0,
  failed: 0,
  drafts: 0,
  pendingAttachments: 0,
  interruptedTransfers: 0,
};

function connection(partial: Partial<ConnectionSnapshot>): ConnectionSnapshot {
  return {
    phase: "connected",
    apiReachable: true,
    socketConnected: true,
    sessionValid: true,
    retryCount: 0,
    attemptId: 1,
    lastConnectedAt: null,
    lastDisconnectReason: null,
    lastError: null,
    lastSyncAt: null,
    manualRecoveryInFlight: false,
    nextRetryMs: null,
    syncInFlight: false,
    ...partial,
  };
}

function snapshot(partial?: Partial<DiagnosticsSnapshot["application"]>): DiagnosticsSnapshot {
  return {
    generatedAt: new Date().toISOString(),
    application: {
      version: "0.3.1",
      channel: "stable",
      electronVersion: "39.0.0",
      operatingSystem: "Windows",
      uptimeSeconds: 120,
      backgroundMode: "active",
      safeMode: false,
      hardwareAcceleration: true,
      packaged: true,
      lastHealthyAt: null,
      lastRecoveryAt: null,
      ...partial,
    },
    storage: {
      runtimeCacheBytes: 1024 * 1024,
      offlineStateBytes: 2048,
      mediaCacheBytes: 0,
      updateBytes: 0,
      logBytes: 0,
      availableDiskBytes: 50 * 1024 * 1024 * 1024,
      localDatabase: "unavailable",
      searchIndex: "unavailable",
    },
    background: {
      notificationsAvailable: true,
      notificationPaused: false,
      privacy: "preview",
      trayEnabled: true,
      startupWithWindows: false,
      backgroundAllowed: true,
      doNotDisturb: null,
    },
    logging: {
      verboseUntil: null,
      retentionDays: 14,
      maximumFileBytes: 5_000_000,
    },
    e2eeFoundation: {
      securityClaim: "End-to-end encryption is not currently available",
      protocol: "unavailable",
      storage: "uninitialized",
      localSearch: "unavailable",
      productionReady: false,
      protocolSpikePackaged: false,
    },
  };
}

function update(partial?: Partial<DesktopUpdateStatus>): DesktopUpdateStatus {
  return {
    currentVersion: "0.3.1",
    channel: "stable",
    latestVersion: null,
    updateAvailable: false,
    lastCheckedAt: new Date().toISOString(),
    releaseNotes: null,
    downloadUrl: null,
    canInstall: false,
    unavailableReason: "up_to_date",
    feedConfigured: true,
    isPackaged: true,
    preferences: {
      autoCheck: true,
      autoDownload: true,
      installBehavior: "ask",
      downloadOnMetered: false,
      downloadOnBattery: true,
    },
    downloadPhase: "idle",
    downloadBytes: 0,
    downloadTotalBytes: null,
    downloadPercent: null,
    verified: false,
    readyToInstall: false,
    pendingInstallMode: null,
    packagePath: null,
    lastError: null,
    snoozeUntil: null,
    rollbackAvailable: false,
    awaitingStartupHealth: false,
    lifecycle: "idle",
    ...partial,
  };
}

describe("buildDiagnosticsHealth", () => {
  it("reports healthy when connection, messages, storage, and app are fine", () => {
    const model = buildDiagnosticsHealth({
      connection: connection({}),
      messages: emptyMessages,
      snapshot: snapshot(),
      update: update(),
    });
    assert.equal(model.overall, "healthy");
    assert.equal(model.titleKey, "desktopSystems.diagnostics.overall.healthy");
    assert.equal(model.issues.length, 0);
    assert.equal(
      model.categories.find((item) => item.id === "connection")?.statusKey,
      "desktopSystems.diagnostics.category.connection.connected",
    );
    assert.equal(
      model.categories.find((item) => item.id === "messages")?.statusKey,
      "desktopSystems.diagnostics.category.messages.healthy",
    );
  });

  it("surfaces realtime degradation as a warning with reconnect action", () => {
    const model = buildDiagnosticsHealth({
      connection: connection({ phase: "degraded", socketConnected: false }),
      messages: emptyMessages,
      snapshot: snapshot(),
      update: update(),
    });
    assert.equal(model.overall, "warning");
    assert.ok(model.issues.some((issue) => issue.id === "realtime-unavailable"));
    assert.equal(
      model.issues.find((issue) => issue.id === "realtime-unavailable")?.action,
      "reconnect",
    );
  });

  it("treats offline connection as an error", () => {
    const model = buildDiagnosticsHealth({
      connection: connection({
        phase: "offline",
        apiReachable: false,
        socketConnected: false,
      }),
      messages: emptyMessages,
      snapshot: snapshot(),
      update: update(),
    });
    assert.equal(model.overall, "error");
    assert.equal(model.titleKey, "desktopSystems.diagnostics.overall.error");
    assert.ok(model.issues.some((issue) => issue.id === "connection-offline"));
  });

  it("prioritizes failed messages with retry action", () => {
    const model = buildDiagnosticsHealth({
      connection: connection({}),
      messages: { ...emptyMessages, failed: 2 },
      snapshot: snapshot(),
      update: update(),
    });
    assert.equal(model.overall, "error");
    const issue = model.issues.find((item) => item.id === "messages-failed");
    assert.ok(issue);
    assert.equal(issue?.action, "retryMessages");
    assert.equal(issue?.detailParams?.count, 2);
  });

  it("marks checking while snapshot is still loading", () => {
    const model = buildDiagnosticsHealth({
      connection: connection({ phase: "connected" }),
      messages: emptyMessages,
      snapshot: null,
      update: null,
      loadingSnapshot: true,
    });
    assert.equal(model.categories.find((item) => item.id === "storage")?.severity, "checking");
    assert.equal(model.categories.find((item) => item.id === "application")?.severity, "checking");
  });

  it("marks unavailable diagnostics without inventing values", () => {
    const model = buildDiagnosticsHealth({
      connection: connection({}),
      messages: emptyMessages,
      snapshot: null,
      update: null,
      loadingSnapshot: false,
    });
    assert.equal(
      model.categories.find((item) => item.id === "storage")?.statusKey,
      "desktopSystems.diagnostics.category.storage.unavailable",
    );
    assert.equal(
      model.categories.find((item) => item.id === "updates")?.statusKey,
      "desktopSystems.diagnostics.category.updates.unavailable",
    );
  });

  it("warns for safe mode without inventing health scores", () => {
    const model = buildDiagnosticsHealth({
      connection: connection({}),
      messages: emptyMessages,
      snapshot: snapshot({ safeMode: true }),
      update: update(),
    });
    assert.equal(model.overall, "warning");
    assert.ok(model.issues.some((issue) => issue.id === "safe-mode"));
  });

  it("maps connection phases to human-readable label keys", () => {
    assert.equal(
      connectionPhaseLabelKey("reconnecting"),
      "desktopSystems.diagnostics.phases.reconnecting",
    );
    assert.equal(connectionPhaseLabelKey("failed"), "desktopSystems.diagnostics.phases.failed");
  });
});
