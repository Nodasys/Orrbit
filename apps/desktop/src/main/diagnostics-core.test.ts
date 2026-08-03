import assert from "node:assert/strict";
import test from "node:test";
import type { DiagnosticsSnapshot } from "../preload/bridge-types.js";
import {
  buildDiagnosticReport,
  isDiagnosticRepairAction,
  sanitizeDiagnosticValue,
  shouldRateLimitLog,
  shouldRotateLog,
} from "./diagnostics-core.js";

test("diagnostic reports remove credentials, private content, email, and home paths", () => {
  const diagnostics = {
    generatedAt: "2026-01-01T00:00:00.000Z",
    application: {
      version: "1.0.0",
      channel: "stable",
      electronVersion: "33",
      operatingSystem: "Windows 11",
      uptimeSeconds: 10,
      backgroundMode: "active",
      safeMode: false,
      hardwareAcceleration: true,
      packaged: true,
      lastHealthyAt: null,
      lastRecoveryAt: null,
    },
    storage: {
      runtimeCacheBytes: 0,
      offlineStateBytes: 10,
      mediaCacheBytes: null,
      updateBytes: 0,
      logBytes: 0,
      availableDiskBytes: 100,
      localDatabase: "unavailable",
      searchIndex: "unavailable",
    },
    background: {
      notificationsAvailable: true,
      notificationPaused: false,
      privacy: "generic",
      trayEnabled: true,
      startupWithWindows: false,
      backgroundAllowed: true,
      doNotDisturb: null,
    },
    logging: {
      verboseUntil: null,
      retentionDays: 7,
      maximumFileBytes: 1_048_576,
    },
    e2eeFoundation: {
      securityClaim: "End-to-end encryption is not currently available",
      protocol: "unavailable",
      storage: "unavailable",
      localSearch: "unavailable",
      productionReady: false,
      protocolSpikePackaged: false,
    },
  } satisfies DiagnosticsSnapshot;
  const report = buildDiagnosticReport(
    diagnostics,
    {
      connection: { authorization: "Bearer secret", lastError: "C:\\Users\\Kevin\\secret" },
      messages: { content: "private message", drafts: ["hidden"] },
      update: { email: "person@example.com" },
      resourcePolicy: {},
      voice: {},
    },
    [{ message: "token=abc", body: "notification text" }],
    { id: "safe-id", now: diagnostics.generatedAt },
  );
  const text = JSON.stringify(report);
  assert.equal(text.includes("secret"), false);
  assert.equal(text.includes("private message"), false);
  assert.equal(text.includes("person@example.com"), false);
  assert.equal(text.includes("Kevin"), false);
  assert.equal(report.reportId, "safe-id");
});

test("repairs are explicitly allowlisted and repeated logs are bounded", () => {
  assert.equal(isDiagnosticRepairAction("runtime-caches"), true);
  assert.equal(isDiagnosticRepairAction("delete-account"), false);
  assert.equal(shouldRateLimitLog({ signature: "same", at: 1_000 }, "same", 20_000), true);
  assert.equal(shouldRateLimitLog({ signature: "same", at: 1_000 }, "same", 40_000), false);
  assert.equal(shouldRotateLog(1_048_576, 1_048_576), true);
  assert.equal(shouldRotateLog(1_048_575, 1_048_576), false);
  assert.deepEqual(sanitizeDiagnosticValue({ password: "x" }), { password: "[REDACTED]" });
});
