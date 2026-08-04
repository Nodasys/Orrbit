import { formatAuditEvent, humanizeAction } from "@orrbit/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  AppMetadata,
  DesktopUpdateStatus,
  DiagnosticReport,
  DiagnosticsSnapshot,
  GlobalShortcutStatus,
  OfflineAccountState,
  RecoveryStatus,
} from "../../../../../preload/bridge-types.js";
import {
  api,
  type OperationsBackup,
  type OperationsOverview,
  type OperationsReliabilityRun,
} from "../../../lib/api.js";
import { config } from "../../../lib/config.js";
import { copyToClipboard } from "../../../lib/clipboard.js";
import { type ConnectionSnapshot, connectionManager } from "../../../lib/connection-manager.js";
import { featureReason, isFeatureEnabled } from "../../../lib/feature-flags.js";
import { offlineAccountId } from "../../../lib/offline-account.js";
import { outbox } from "../../../lib/outbox.js";
import { voiceSessionManager } from "../../../lib/voice-session-manager.js";
import {
  detectHostingMode,
  hostingResponsibilityCopy,
  PUBLISHER_PLACEHOLDERS,
} from "../../../settings/hosting-legal.js";
import { useAppActivityStore } from "../../../store/app-activity.js";
import { useAuthStore } from "../../../store/auth.js";
import { useSettingsStore } from "../../../store/settings.js";
import { useStartupStore } from "../../../store/startup.js";
import { useUiStore } from "../../../store/ui.js";
import { SystemStatusView } from "../../status/SystemStatusView.js";
import { Button } from "../../ui/Button.js";
import { OrrbitLogo } from "../../ui/OrrbitLogo.js";
import { Spinner } from "../../ui/Spinner.js";
import {
  ComingLaterRow,
  SaveFeedback,
  SectionNavLink,
  SettingsRow,
  SettingsSection,
  ToggleRow,
} from "../SettingsControls.js";

export function DataStorageSection() {
  const { t } = useTranslation();
  const storage = useSettingsStore((s) => s.preferenceDocument.storage);
  const updatePreferenceSection = useSettingsStore((s) => s.updatePreferenceSection);
  const saveState = useSettingsStore((s) => s.saveState);
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);

  return (
    <SettingsSection
      title={t("settings.nav.dataStorage", { defaultValue: "Data and storage" })}
      description="Local download preferences. Data saver lives under Messages and media."
      action={<SaveFeedback state={saveState} />}
    >
      <SectionNavLink
        label={t("desktopSystems.performance.title")}
        description={t("desktopSystems.performance.description")}
        onClick={() => setSettingsSection("application.performance")}
      />
      <SettingsRow
        label={t("desktopSystems.performance.cacheLimit")}
        description={t("desktopSystems.performance.cacheLimitUnavailable")}
      >
        {t("desktopSystems.status.unavailable")}
      </SettingsRow>
      <SectionNavLink
        label="Data saver"
        description="Canonical control is in Messages and media."
        onClick={() => setSettingsSection("application.textMedia")}
      />
      <SectionNavLink
        label={t("settings.nav.backups", { defaultValue: "Backups" })}
        description="Instance backups are managed during setup and updates."
        onClick={() => setSettingsSection("data.backups")}
      />
      {/* Keep unused storage.dataSaver from being a second source of truth */}
      {storage.dataSaver ? (
        <ToggleRow
          label="Legacy storage data-saver flag"
          description="Deprecated. Turn off; use Messages and media → Data saver."
          checked={storage.dataSaver}
          onChange={(dataSaver) => void updatePreferenceSection("storage", { dataSaver })}
        />
      ) : null}
    </SettingsSection>
  );
}

export function BackupsSection() {
  const { t } = useTranslation();
  const [overview, setOverview] = useState<OperationsOverview | null>(null);
  const [backups, setBackups] = useState<OperationsBackup[]>([]);
  const [reliabilityRuns, setReliabilityRuns] = useState<OperationsReliabilityRun[]>([]);
  const [selectedLog, setSelectedLog] = useState<{ runId: string; lines: string[] } | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = async () => {
    const [nextOverview, nextBackups, nextReliability] = await Promise.all([
      api.getOperationsOverview(),
      api.listOperationsBackups(),
      api.listOperationsReliabilityResults(),
    ]);
    setOverview(nextOverview);
    setBackups(nextBackups.backups);
    setReliabilityRuns(nextReliability.runs);
  };

  useEffect(() => {
    void load().catch((error) =>
      setFeedback(error instanceof Error ? error.message : "Operator data unavailable"),
    );
  }, [load]);

  const run = async (name: string, action: () => Promise<unknown>) => {
    setBusy(name);
    setFeedback(null);
    try {
      await action();
      setPassword("");
      setCode("");
      await load();
      setFeedback(`${name} completed.`);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : `${name} failed.`);
    } finally {
      setBusy(null);
    }
  };

  const latest = backups[0] ?? overview?.backup.latest ?? null;
  const bytes = (value?: number) =>
    value === undefined ? "—" : `${(value / 1024 / 1024).toFixed(value > 1024 ** 3 ? 1 : 0)} MB`;
  const state = (ok?: boolean) => (ok ? "Healthy" : "Unavailable");

  return (
    <SettingsSection
      title={t("settings.nav.backups", { defaultValue: "Backups" })}
      description="Infrastructure operator dashboard. Workspace roles do not grant access."
      action={
        <Button size="sm" variant="subtle" onClick={() => void load()} disabled={Boolean(busy)}>
          Refresh
        </Button>
      }
    >
      {feedback && (
        <p className="border-b border-border px-4 py-3 text-xs text-content-muted" role="status">
          {feedback}
        </p>
      )}
      <SettingsRow label="Overall system" description={`Backend ${overview?.version ?? "—"}`}>
        <span className="text-sm text-content">
          {overview && overview.database.ok && overview.storage.ok
            ? "Operational"
            : "Attention required"}
        </span>
      </SettingsRow>
      <SettingsRow
        label="PostgreSQL"
        description={`${overview?.database.latencyMs ?? "—"} ms · ${bytes(overview?.database.sizeBytes)}`}
      >
        {state(overview?.database.ok)}
      </SettingsRow>
      <SettingsRow
        label="Redis"
        description={`${overview?.redis.latencyMs ?? "—"} ms · rebuildable state`}
      >
        {state(overview?.redis.ok)}
      </SettingsRow>
      <SettingsRow
        label="Storage"
        description={`${bytes(overview?.storage.freeBytes)} free of ${bytes(overview?.storage.totalBytes)}`}
      >
        {state(overview?.storage.ok)}
      </SettingsRow>
      <SettingsRow
        label="Server resources"
        description={`${overview?.resources?.cpuCount ?? "—"} CPU · load ${overview?.resources?.loadAverage[0]?.toFixed(2) ?? "—"} · ${bytes(overview?.resources?.memoryFreeBytes)} memory free`}
      >
        {bytes(overview?.resources?.processMemoryBytes)} API RSS
      </SettingsRow>
      <SettingsRow
        label="WebSockets and jobs"
        description={`${overview?.websocket.activeConnections ?? 0} connections · ${overview?.jobs.queued ?? 0} queued · ${overview?.jobs.failed ?? 0} failed`}
      >
        {overview?.jobs.failed ? "Attention" : "Healthy"}
      </SettingsRow>
      <SettingsRow
        label="Recovery objectives"
        description={`Configured: RPO ${overview?.backup.configuredRpoHours ?? "—"} h, RTO ${overview?.backup.configuredRtoMinutes ?? "—"} min. Measured restore: ${overview?.backup.measuredRestoreMinutes ?? "not tested"} min.`}
      >
        {overview?.backup.offHostConfigured ? "Off-host configured" : "Off-host required"}
      </SettingsRow>
      <SettingsRow
        label="Latest valid backup"
        description={
          latest
            ? `${new Date(latest.createdAt).toLocaleString()} · ${bytes(latest.archiveSizeBytes)} · ${latest.kind}`
            : "No valid backup exists"
        }
      >
        {latest?.lastRestoreTest?.result === "passed" ? "Restore-tested" : "Verification required"}
      </SettingsRow>
      <SettingsRow
        label="Current migration"
        description={
          overview?.migration
            ? `${overview.migration.name} · ${new Date(overview.migration.appliedAt).toLocaleString()}`
            : "No migration metadata"
        }
      >
        {overview?.synchronization.unpublished ?? 0} sync events pending
      </SettingsRow>
      <div className="border-b border-border px-4 py-4">
        <p className="mb-3 text-sm font-medium text-content">Operator reauthentication</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Password"
            className="h-10 rounded-md border border-border bg-bg px-3 text-sm text-content"
            aria-label="Operator password"
          />
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="2FA code (when enabled)"
            className="h-10 rounded-md border border-border bg-bg px-3 text-sm text-content"
            aria-label="Two-factor code"
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            loading={busy === "Backup"}
            disabled={!password || Boolean(busy)}
            onClick={() =>
              void run("Backup", () =>
                api.createOperationsBackup({ password, code: code || undefined }),
              )
            }
          >
            Create protected backup
          </Button>
          <Button
            size="sm"
            variant="subtle"
            loading={busy === "Verification"}
            disabled={!password || !latest || Boolean(busy)}
            onClick={() =>
              latest &&
              void run("Verification", () =>
                api.verifyOperationsBackup(latest.backupId, { password, code: code || undefined }),
              )
            }
          >
            Verify latest
          </Button>
          <Button
            size="sm"
            variant="subtle"
            loading={busy === "Restore test"}
            disabled={!password || !latest || Boolean(busy)}
            onClick={() =>
              latest &&
              void run("Restore test", () =>
                api.testOperationsRestore(latest.backupId, { password, code: code || undefined }),
              )
            }
          >
            Isolated restore test
          </Button>
          <Button
            size="sm"
            variant="ghost"
            loading={busy === "Maintenance"}
            disabled={!password || Boolean(busy)}
            onClick={() =>
              void run("Maintenance", () =>
                api.setOperationsMaintenance({
                  enabled: !overview?.maintenance.enabled,
                  message: overview?.maintenance.enabled
                    ? undefined
                    : "Scheduled server maintenance",
                  password,
                  code: code || undefined,
                }),
              )
            }
          >
            {overview?.maintenance.enabled ? "Exit maintenance" : "Enter maintenance"}
          </Button>
        </div>
      </div>
      <div className="border-b border-border px-4 py-4">
        <p className="mb-2 text-sm font-medium text-content">Current alerts</p>
        {overview?.alerts.filter((alert) => alert.status === "active").length ? (
          overview.alerts
            .filter((alert) => alert.status === "active")
            .map((alert) => (
              <div key={alert.key} className="mb-2 rounded-md border border-border bg-bg px-3 py-2">
                <p className="text-xs font-semibold uppercase text-content">
                  {alert.severity}: {alert.title}
                </p>
                <p className="mt-1 text-xs text-content-muted">{alert.remediation}</p>
              </div>
            ))
        ) : (
          <p className="text-xs text-content-muted">No active alerts.</p>
        )}
      </div>
      <div className="border-b border-border px-4 py-4">
        <p className="mb-2 text-sm font-medium text-content">Reliability and release validation</p>
        {reliabilityRuns.length ? (
          <div className="space-y-2">
            {reliabilityRuns.slice(0, 5).map((run) => {
              const failed = run.scenarios.filter(
                (scenario) => scenario.status === "failed",
              ).length;
              const migration = run.scenarios.find((scenario) => scenario.category === "migration");
              const backup = run.scenarios.find((scenario) => scenario.category === "backup");
              return (
                <div key={run.runId} className="rounded-md border border-border bg-bg px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-content">
                        {run.category} · {run.status} · {run.environment}
                      </p>
                      <p className="mt-1 text-xs text-content-muted">
                        {new Date(run.completedAt).toLocaleString()} · build {run.build} ·{" "}
                        {run.commit.slice(0, 8)} · {(run.durationMs / 1000).toFixed(1)} s · {failed}{" "}
                        failed
                      </p>
                      <p className="mt-1 text-xs text-content-muted">
                        Migration {migration?.status ?? "not run"} · backup{" "}
                        {backup?.status ?? "not run"}
                        {run.regressions.length
                          ? ` · ${run.regressions.length} performance regression(s)`
                          : ""}
                      </p>
                    </div>
                    {run.logAvailable && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void api
                            .getOperationsReliabilityResult(run.runId)
                            .then(({ run: detail }) =>
                              setSelectedLog({ runId: run.runId, lines: detail.sanitizedLog }),
                            )
                            .catch((error) =>
                              setFeedback(
                                error instanceof Error ? error.message : "Log unavailable",
                              ),
                            )
                        }
                      >
                        Sanitized log
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-content-muted">
            No persisted reliability run is available in this environment.
          </p>
        )}
        {selectedLog && (
          <div className="mt-3 rounded-md border border-border bg-bg p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-content">
                Sanitized log · {selectedLog.runId}
              </p>
              <Button size="sm" variant="ghost" onClick={() => setSelectedLog(null)}>
                Close
              </Button>
            </div>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs text-content-muted">
              {selectedLog.lines.slice(-200).join("\n")}
            </pre>
          </div>
        )}
      </div>
      <SettingsRow
        label="Production restore"
        description="Run the host restore command while application writers are stopped. The previous database and storage are retained as recovery copies."
      >
        CLI only
      </SettingsRow>
      <SettingsRow
        label="Recent deployments"
        description={
          overview?.deployments
            .slice(0, 3)
            .map((item) => `${item.targetVersion}: ${item.status}`)
            .join(" · ") || "No deployment history"
        }
      >
        {overview?.deployments.length ?? 0}
      </SettingsRow>
      <SettingsRow
        label="Active incidents and sanitized errors"
        description={`${overview?.incidents?.map((incident) => incident.title).join(" · ") || "No active incidents"} · ${overview?.recentErrors?.length ?? 0} recent server errors`}
      >
        Aggregate only
      </SettingsRow>
      <SettingsRow
        label="Backup history"
        description={
          backups
            .slice(0, 5)
            .map((backup) => `${backup.backupId} (${backup.kind})`)
            .join(" · ") || "Empty"
        }
      >
        {backups.length}
      </SettingsRow>
      <SettingsRow
        label="Private data"
        description="Metrics and alerts contain aggregate operational data only; message contents and raw secrets are excluded."
      >
        Sanitized
      </SettingsRow>
    </SettingsSection>
  );
}

export function DiagnosticsSection() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const policy = useAppActivityStore((s) => s.policy);
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);
  const [snapshot, setSnapshot] = useState<DiagnosticsSnapshot | null>(null);
  const [connection, setConnection] = useState<ConnectionSnapshot>(connectionManager.getState());
  const [offline, setOffline] = useState<OfflineAccountState | null>(null);
  const [update, setUpdate] = useState<DesktopUpdateStatus | null>(null);
  const [shortcut, setShortcut] = useState<GlobalShortcutStatus | null>(null);
  const [recovery, setRecovery] = useState<RecoveryStatus | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [report, setReport] = useState<DiagnosticReport | null>(null);
  const [testing, setTesting] = useState(false);
  const [latency, setLatency] = useState<number | null>(null);
  const [queueVersion, setQueueVersion] = useState(0);
  const testAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    const load = () =>
      void Promise.all([
        window.orrbit.diagnostics.get().then(setSnapshot),
        window.orrbit.recovery.get().then(setRecovery),
        window.orrbit.updates?.getStatus().then(setUpdate),
        window.orrbit.globalShortcut.get().then(setShortcut),
        user
          ? window.orrbit.offline
              .load(offlineAccountId(user.id))
              .then(setOffline)
              .catch(() => setOffline(null))
          : Promise.resolve(),
      ]);
    load();
    const stopConnection = connectionManager.subscribe(setConnection);
    const stopOutbox = outbox.subscribe(() => setQueueVersion((value) => value + 1));
    const stopShortcut = window.orrbit.globalShortcut.subscribe(setShortcut);
    const stopUpdate = window.orrbit.updates?.onProgress(setUpdate);
    return () => {
      testAbort.current?.abort();
      stopConnection();
      stopOutbox();
      stopShortcut();
      stopUpdate?.();
    };
  }, [user]);

  const messageMetrics = useMemo(() => {
    void queueVersion;
    const metrics = outbox.getMetrics();
    return {
      ...metrics,
      drafts: offline?.drafts.length ?? 0,
      pendingAttachments: metrics.pendingAttachments + (offline?.attachments.length ?? 0),
      interruptedTransfers:
        offline?.attachments.filter((attachment) => attachment.missing).length ?? 0,
    };
  }, [offline, queueVersion]);

  const reportSummary = () => ({
    connection: {
      phase: connection.phase,
      apiReachable: connection.apiReachable,
      socketConnected: connection.socketConnected,
      sessionValid: connection.sessionValid,
      retryCount: connection.retryCount,
      lastConnectedAt: connection.lastConnectedAt,
      lastSyncAt: connection.lastSyncAt,
      offline: policy.offline,
      apiLatencyMs: latency,
    },
    messages: messageMetrics,
    update: update
      ? {
          currentVersion: update.currentVersion,
          channel: update.channel,
          lastCheckedAt: update.lastCheckedAt,
          lifecycle: update.lifecycle,
          downloadPercent: update.downloadPercent,
          readyToInstall: update.readyToInstall,
          rollbackAvailable: update.rollbackAvailable,
          awaitingStartupHealth: update.awaitingStartupHealth,
        }
      : {},
    resourcePolicy: policy,
    voice: voiceSessionManager.getDiagnostics(),
  });

  const runConnectionTest = async () => {
    testAbort.current?.abort();
    const controller = new AbortController();
    testAbort.current = controller;
    setTesting(true);
    setLatency(null);
    const timeout = window.setTimeout(() => controller.abort(), 5_000);
    const started = performance.now();
    try {
      const response = await fetch(`${config.apiUrl}/health`, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!response.ok && response.status !== 503) throw new Error("unreachable");
      setLatency(Math.round(performance.now() - started));
      setFeedback(t("desktopSystems.diagnostics.testComplete"));
    } catch {
      if (!controller.signal.aborted) {
        setFeedback(t("desktopSystems.diagnostics.testFailed"));
      }
    } finally {
      window.clearTimeout(timeout);
      if (testAbort.current === controller) testAbort.current = null;
      setTesting(false);
    }
  };

  return (
    <SettingsSection
      title={t("desktopSystems.diagnostics.title")}
      description={t("desktopSystems.diagnostics.description")}
    >
      <h3 className="px-4 pt-4 text-xs font-semibold uppercase tracking-wide text-content-faint">
        {t("desktopSystems.diagnostics.application")}
      </h3>
      <SettingsRow label={t("desktopSystems.diagnostics.version")}>
        {snapshot
          ? `${snapshot.application.version} · ${snapshot.application.channel}`
          : t("desktopSystems.status.checking")}
      </SettingsRow>
      <SettingsRow label={t("desktopSystems.diagnostics.environment")}>
        {snapshot
          ? `${snapshot.application.operatingSystem} · Electron ${snapshot.application.electronVersion}`
          : t("desktopSystems.status.checking")}
      </SettingsRow>
      <SettingsRow label={t("desktopSystems.diagnostics.runtime")}>
        {snapshot
          ? `${snapshot.application.backgroundMode} · ${snapshot.application.uptimeSeconds}s · ${
              snapshot.application.safeMode
                ? t("desktopSystems.status.safeMode")
                : t("desktopSystems.status.healthy")
            }`
          : t("desktopSystems.status.checking")}
      </SettingsRow>

      <h3 className="border-t border-border px-4 pt-4 text-xs font-semibold uppercase tracking-wide text-content-faint">
        {t("desktopSystems.diagnostics.connection")}
      </h3>
      <SettingsRow label={t("desktopSystems.diagnostics.connectionState")}>
        {connection.phase} · {connection.apiReachable ? "API ✓" : "API —"} ·{" "}
        {connection.socketConnected ? "WebSocket ✓" : "WebSocket —"}
      </SettingsRow>
      <SettingsRow label={t("desktopSystems.diagnostics.synchronization")}>
        {connection.lastSyncAt
          ? new Date(connection.lastSyncAt).toLocaleString()
          : t("desktopSystems.status.unavailable")}
      </SettingsRow>
      <SettingsRow
        label={t("desktopSystems.diagnostics.connectionTest")}
        description={t("desktopSystems.diagnostics.connectionTestDescription")}
      >
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="subtle"
            loading={testing}
            onClick={() => void runConnectionTest()}
          >
            {latency === null
              ? t("desktopSystems.diagnostics.runTest")
              : t("desktopSystems.diagnostics.latency", { value: latency })}
          </Button>
          {testing && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                testAbort.current?.abort();
                setFeedback(t("desktopSystems.diagnostics.testCancelled"));
              }}
            >
              {t("desktopSystems.diagnostics.cancelTest")}
            </Button>
          )}
        </div>
      </SettingsRow>

      <h3 className="border-t border-border px-4 pt-4 text-xs font-semibold uppercase tracking-wide text-content-faint">
        {t("desktopSystems.diagnostics.messages")}
      </h3>
      <SettingsRow label={t("desktopSystems.diagnostics.delivery")}>
        {t("desktopSystems.diagnostics.deliveryCounts", messageMetrics)}
      </SettingsRow>
      <SettingsRow
        label={t("desktopSystems.diagnostics.localState")}
        description={t("desktopSystems.diagnostics.noPrivateContent")}
      >
        {t("desktopSystems.diagnostics.localCounts", messageMetrics)}
      </SettingsRow>
      <SettingsRow label={t("desktopSystems.diagnostics.retryFailed")}>
        <Button
          size="sm"
          variant="subtle"
          disabled={messageMetrics.failed === 0}
          onClick={() =>
            void outbox
              .retryAllFailed()
              .then((count) => setFeedback(t("desktopSystems.diagnostics.retried", { count })))
          }
        >
          {t("desktopSystems.diagnostics.retry")}
        </Button>
      </SettingsRow>

      <h3 className="border-t border-border px-4 pt-4 text-xs font-semibold uppercase tracking-wide text-content-faint">
        {t("desktopSystems.diagnostics.storage")}
      </h3>
      <SettingsRow label={t("desktopSystems.diagnostics.cacheUsage")}>
        {snapshot
          ? t("desktopSystems.diagnostics.storageCounts", {
              cache: formatDiagnosticBytes(snapshot.storage.runtimeCacheBytes),
              offline: formatDiagnosticBytes(snapshot.storage.offlineStateBytes),
              updates: formatDiagnosticBytes(snapshot.storage.updateBytes),
            })
          : t("desktopSystems.status.checking")}
      </SettingsRow>
      <SettingsRow label={t("desktopSystems.diagnostics.diskAvailable")}>
        {formatDiagnosticBytes(snapshot?.storage.availableDiskBytes ?? null)}
      </SettingsRow>
      <SettingsRow label={t("desktopSystems.diagnostics.unsupportedLocalSystems")}>
        {t("desktopSystems.status.unavailable")}
      </SettingsRow>

      <h3 className="border-t border-border px-4 pt-4 text-xs font-semibold uppercase tracking-wide text-content-faint">
        {t("desktopSystems.diagnostics.updatesBackground")}
      </h3>
      <SettingsRow label={t("desktopSystems.diagnostics.updateState")}>
        {update
          ? `${update.lifecycle} · ${
              update.lastCheckedAt
                ? new Date(update.lastCheckedAt).toLocaleString()
                : t("desktopSystems.status.notConfigured")
            }`
          : t("desktopSystems.status.unavailable")}
      </SettingsRow>
      <SettingsRow label={t("desktopSystems.diagnostics.backgroundState")}>
        {snapshot
          ? `${snapshot.application.backgroundMode} · ${
              snapshot.background.trayEnabled
                ? t("desktopSystems.status.enabled")
                : t("desktopSystems.status.disabled")
            } · ${snapshot.background.privacy}`
          : t("desktopSystems.status.checking")}
      </SettingsRow>
      <SettingsRow label={t("desktopSystems.diagnostics.resourcePolicy")}>
        {policy.reasonCodes.length > 0
          ? policy.reasonCodes.join(", ")
          : t("desktopSystems.status.active")}
      </SettingsRow>
      <SettingsRow label={t("desktopSystems.diagnostics.globalShortcut")}>
        {shortcut
          ? `${shortcut.accelerator} · ${shortcut.reason}`
          : t("desktopSystems.status.checking")}
      </SettingsRow>

      <h3 className="border-t border-border px-4 pt-4 text-xs font-semibold uppercase tracking-wide text-content-faint">
        {t("desktopSystems.diagnostics.repairs")}
      </h3>
      <SettingsRow
        label={t("desktopSystems.diagnostics.reconnect")}
        description={t("desktopSystems.diagnostics.reconnectDescription")}
      >
        <Button
          size="sm"
          variant="subtle"
          onClick={() =>
            void connectionManager
              .recoverNow()
              .then(() => setFeedback(t("desktopSystems.diagnostics.reconnectComplete")))
          }
        >
          {t("desktopSystems.diagnostics.reconnect")}
        </Button>
      </SettingsRow>
      <SettingsRow
        label={t("desktopSystems.diagnostics.repairCaches")}
        description={t("desktopSystems.diagnostics.repairCachesDescription")}
      >
        <Button
          size="sm"
          variant="subtle"
          onClick={() =>
            void window.orrbit.diagnostics
              .repair("runtime-caches")
              .then(() => setFeedback(t("desktopSystems.diagnostics.cacheRepaired")))
          }
        >
          {t("desktopSystems.diagnostics.repair")}
        </Button>
      </SettingsRow>
      <SettingsRow label={t("desktopSystems.diagnostics.logs")}>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="subtle"
            onClick={() => void window.orrbit.diagnostics.openLogs()}
          >
            {t("desktopSystems.diagnostics.openLogs")}
          </Button>
          <Button
            size="sm"
            variant="subtle"
            onClick={() =>
              void window.orrbit.diagnostics
                .clearOldLogs()
                .then(() => setFeedback(t("desktopSystems.diagnostics.oldLogsCleared")))
            }
          >
            {t("desktopSystems.diagnostics.clearOldLogs")}
          </Button>
          <Button
            size="sm"
            variant="subtle"
            onClick={() =>
              void window.orrbit.diagnostics
                .setVerbose(!snapshot?.logging.verboseUntil)
                .then(() => window.orrbit.diagnostics.get().then(setSnapshot))
            }
          >
            {snapshot?.logging.verboseUntil
              ? t("desktopSystems.diagnostics.disableVerbose")
              : t("desktopSystems.diagnostics.enableVerbose")}
          </Button>
        </div>
      </SettingsRow>
      <SettingsRow
        label={
          recovery?.safeMode
            ? t("desktopSystems.diagnostics.restartNormal")
            : t("desktopSystems.diagnostics.restartSafe")
        }
      >
        <Button
          size="sm"
          variant="subtle"
          onClick={() =>
            void (recovery?.safeMode
              ? window.orrbit.recovery.restartNormal()
              : window.orrbit.recovery.restartSafeOnce())
          }
        >
          {t("desktopSystems.diagnostics.restart")}
        </Button>
      </SettingsRow>

      <h3 className="border-t border-border px-4 pt-4 text-xs font-semibold uppercase tracking-wide text-content-faint">
        {t("desktopSystems.diagnostics.export")}
      </h3>
      <SettingsRow
        label={t("desktopSystems.diagnostics.sanitizedReport")}
        description={t("desktopSystems.diagnostics.reportDescription")}
      >
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="subtle"
            onClick={() =>
              void window.orrbit.diagnostics.previewReport(reportSummary()).then(setReport)
            }
          >
            {t("desktopSystems.diagnostics.preview")}
          </Button>
          <Button
            size="sm"
            variant="subtle"
            onClick={() => void window.orrbit.diagnostics.exportReport(reportSummary())}
          >
            {t("desktopSystems.diagnostics.exportAction")}
          </Button>
        </div>
      </SettingsRow>
      {report && (
        <details className="border-t border-border px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium text-content">
            {t("desktopSystems.diagnostics.previewTitle")}
          </summary>
          <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded bg-bg p-3 text-[11px] text-content-muted">
            {JSON.stringify(report, null, 2)}
          </pre>
        </details>
      )}
      {feedback && (
        <p
          className="border-t border-border px-4 py-2 text-xs text-content-muted"
          role="status"
          aria-live="polite"
        >
          {feedback}
        </p>
      )}
      <SectionNavLink
        label={t("settings.nav.advanced", { defaultValue: "Advanced" })}
        description={t("desktopSystems.diagnostics.advancedDescription")}
        onClick={() => setSettingsSection("application.advanced")}
      />
      <SectionNavLink
        label={t("settings.nav.reportProblem", { defaultValue: "Report a problem" })}
        onClick={() => setSettingsSection("help.report")}
      />
    </SettingsSection>
  );
}

function formatDiagnosticBytes(value: number | null): string {
  if (value === null) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let amount = value;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit += 1;
  }
  return `${amount.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function ActivityHistorySection() {
  const { t, i18n } = useTranslation();
  const activityEvents = useSettingsStore((s) => s.activityEvents);
  const activityCursor = useSettingsStore((s) => s.activityCursor);
  const loadActivity = useSettingsStore((s) => s.loadActivity);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void loadActivity(true);
  }, [loadActivity]);

  return (
    <SettingsSection
      title={t("settings.nav.activityHistory", { defaultValue: "Activity history" })}
      description={t("settings.activityDescription", {
        defaultValue: "Recent security and account events.",
      })}
    >
      {activityEvents.length === 0 ? (
        <p className="px-4 py-4 text-sm text-content-muted">
          {t("settings.activityEmpty", { defaultValue: "No activity recorded yet." })}
        </p>
      ) : (
        activityEvents.map((event) => {
          const formatted = formatAuditEvent({
            action: event.action,
            actorName: event.actorDisplayName ?? t("audit.unknownActor"),
            metadata: event.metadata,
            targetType: event.targetType,
          });
          const title =
            formatted.titleKey === "audit.generic"
              ? humanizeAction(event.action)
              : t(formatted.titleKey);
          const categoryKey = {
            workspace: "audit.categoryWorkspace",
            channel: "audit.categoryChannel",
            member: "audit.categoryMember",
            invite: "audit.categoryInvite",
            role: "audit.categoryRole",
            other: "audit.categoryOther",
          }[formatted.category];

          return (
            <SettingsRow
              key={event.id}
              label={title}
              description={new Date(event.createdAt).toLocaleString(i18n.language, {
                day: "numeric",
                month: "short",
                year: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}
            >
              <span className="text-xs text-content-faint">{t(categoryKey)}</span>
            </SettingsRow>
          );
        })
      )}
      {activityCursor && (
        <div className="border-t border-border px-4 py-3">
          <Button
            size="sm"
            variant="subtle"
            loading={loading}
            onClick={() => {
              setLoading(true);
              void loadActivity(false).finally(() => setLoading(false));
            }}
          >
            {t("audit.loadMore")}
          </Button>
        </div>
      )}
    </SettingsSection>
  );
}

export function ExportDataSection() {
  const { t } = useTranslation();
  const exportJobs = useSettingsStore((s) => s.exportJobs);
  const requestExport = useSettingsStore((s) => s.requestExport);
  const downloadExport = useSettingsStore((s) => s.downloadExport);
  const refreshExports = useSettingsStore((s) => s.refreshExports);
  const saveState = useSettingsStore((s) => s.saveState);
  const capabilities = useSettingsStore((s) => s.capabilities);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const [selected, setSelected] = useState<string[]>(["account", "profile"]);

  useEffect(() => {
    void refreshExports();
  }, [refreshExports]);

  useEffect(() => {
    if (!exportJobs.some((job) => job.status === "pending" || job.status === "processing")) {
      return;
    }
    const timer = window.setInterval(() => void refreshExports(), 3_000);
    return () => window.clearInterval(timer);
  }, [exportJobs, refreshExports]);

  const sections = [
    { value: "account", label: "Account" },
    { value: "profile", label: "Profile" },
    { value: "messages", label: "Messages" },
    { value: "files", label: "Files" },
    { value: "workspaces", label: "Workspaces" },
    { value: "loginHistory", label: "Login history" },
  ] as const;

  const localExportAvailable = capabilities?.available.localJsonExport ?? true;

  return (
    <SettingsSection
      title={t("settings.nav.exportData", { defaultValue: "Export data" })}
      description="Download a copy of your Orrbit data."
      action={<SaveFeedback state={saveState} />}
    >
      {!localExportAvailable && (
        <p className="border-b border-border px-4 py-3 text-xs text-content-muted">
          {capabilities?.unavailable.localJsonExport?.reason ??
            "Data export is temporarily unavailable."}
        </p>
      )}
      <div className="border-b border-border px-4 py-3">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-content-faint">
          Sections to include
        </p>
        <div className="flex flex-wrap gap-2">
          {sections.map((section) => (
            <label
              key={section.value}
              className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-2 py-1 text-xs text-content-muted"
            >
              <input
                type="checkbox"
                checked={selected.includes(section.value)}
                onChange={() =>
                  setSelected((current) =>
                    current.includes(section.value)
                      ? current.filter((item) => item !== section.value)
                      : [...current, section.value],
                  )
                }
                className="accent-brand"
              />
              {section.label}
            </label>
          ))}
        </div>
        <Button
          size="sm"
          className="mt-3"
          disabled={!localExportAvailable || selected.length === 0}
          onClick={() =>
            void requestExport({
              sections: selected as Array<
                "account" | "profile" | "messages" | "files" | "workspaces" | "loginHistory"
              >,
            })
          }
        >
          Request export
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="mt-3"
          disabled={!userId}
          onClick={async () => {
            if (!userId) return;
            const local = await window.orrbit.offline.load(offlineAccountId(userId));
            const blob = new Blob(
              [
                JSON.stringify(
                  {
                    generatedAt: new Date().toISOString(),
                    drafts: local.drafts,
                    queuedMessages: local.outbox,
                    attachmentPlaceholders: local.attachments,
                  },
                  null,
                  2,
                ),
              ],
              { type: "application/json" },
            );
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = "orrbit-local-drafts-and-queue.json";
            anchor.click();
            URL.revokeObjectURL(url);
          }}
        >
          Export local drafts and queue
        </Button>
      </div>
      {exportJobs.length === 0 ? (
        <p className="px-4 py-4 text-sm text-content-muted">No export jobs yet.</p>
      ) : (
        exportJobs.map((job) => (
          <SettingsRow
            key={job.id}
            label={`Export ${new Date(job.createdAt).toLocaleDateString()}`}
            description={`Status: ${job.status} · Sections: ${job.sections.join(", ")}`}
          >
            {job.downloadAvailable ? (
              <Button size="sm" variant="subtle" onClick={() => void downloadExport(job.id)}>
                Download
              </Button>
            ) : (
              <span className="text-xs text-content-faint">{job.status}</span>
            )}
          </SettingsRow>
        ))
      )}
      {!isFeatureEnabled("advancedExport") && (
        <ComingLaterRow label="Advanced export formats" reason={featureReason("advancedExport")} />
      )}
    </SettingsSection>
  );
}

export function HelpCenterSection() {
  const { t } = useTranslation();
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);

  return (
    <SettingsSection
      title={t("settings.nav.helpCenter", { defaultValue: "Help center" })}
      description="Documentation and support resources."
    >
      <SettingsRow label="Documentation" description="Guides and repository.">
        <a
          href="https://github.com/nodasys/orrbit"
          className="text-sm text-brand hover:underline"
          target="_blank"
          rel="noreferrer"
        >
          Open
        </a>
      </SettingsRow>
      <SectionNavLink
        label={t("settings.nav.keyboardShortcuts", { defaultValue: "Keyboard shortcuts" })}
        description={t("commands.settings.navHint", {
          defaultValue: "View and customize keyboard shortcuts.",
        })}
        onClick={() => setSettingsSection("help.shortcuts")}
      />
      <SectionNavLink
        label={t("settings.nav.reportProblem", { defaultValue: "Report a problem" })}
        onClick={() => setSettingsSection("help.report")}
      />
    </SettingsSection>
  );
}

export { KeyboardShortcutsSection } from "./KeyboardShortcutsSection.js";

export function FeatureRequestsSection() {
  return (
    <SettingsSection title="Feature requests" description="Suggest improvements.">
      <ComingLaterRow label="Submit a request" reason={featureReason("featureRequests")} />
    </SettingsSection>
  );
}

export function SystemStatusSection() {
  return <SystemStatusView />;
}

export function ReportProblemSection() {
  const { t } = useTranslation();
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);
  const [subject, setSubject] = useState("");
  const [details, setDetails] = useState("");
  const [sent, setSent] = useState(false);

  return (
    <SettingsSection
      title={t("settings.nav.reportProblem", { defaultValue: "Report a problem" })}
      description="Copy a report to share with support. Ticket submission is not available yet."
    >
      <div className="flex flex-col gap-3 px-4 py-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-content-muted">Subject</span>
          <input
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            className="h-9 rounded-md border border-border bg-bg px-3 text-sm text-content focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-content-muted">Details</span>
          <textarea
            rows={5}
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            className="rounded-md border border-border bg-bg px-3 py-2 text-sm text-content focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            onClick={() => {
              const text = `${subject.trim() || "Orrbit desktop issue"}\n\n${details.trim()}`;
              void copyToClipboard(text).then((ok) => {
                if (ok) setSent(true);
              });
            }}
            disabled={!details.trim()}
          >
            Copy report
          </Button>
          {sent && (
            <span className="text-xs text-content-muted">Report copied to the clipboard.</span>
          )}
        </div>
      </div>
      <SectionNavLink
        label={t("settings.nav.diagnostics", { defaultValue: "Diagnostics" })}
        description="Attach connection and version details from Diagnostics."
        onClick={() => setSettingsSection("management.diagnostics")}
      />
    </SettingsSection>
  );
}

export function AboutSection() {
  const { t } = useTranslation();
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);
  const [metadata, setMetadata] = useState<AppMetadata | null>(null);
  const [loading, setLoading] = useState(true);
  const [techOpen, setTechOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const activeConnection = useStartupStore((s) => s.activeConnection);

  useEffect(() => {
    void window.orrbit.app
      .metadata()
      .then(setMetadata)
      .finally(() => setLoading(false));
  }, []);

  const hostingMode = detectHostingMode({
    isLocal: activeConnection?.isLocal,
    cloudHostingEnabled: isFeatureEnabled("cloudHosting"),
  });

  const copyTech = async () => {
    if (!metadata) return;
    const text = [
      `Orrbit ${metadata.version}`,
      `Electron ${metadata.electronVersion}`,
      `Platform ${metadata.platform}`,
      `Channel ${metadata.isPackaged ? "production" : "development"}`,
      activeConnection ? `Instance ${activeConnection.instanceName ?? "Orrbit"}` : null,
    ]
      .filter(Boolean)
      .join("\n");
    const ok = await copyToClipboard(text);
    if (ok) setCopied(true);
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-lg border border-border bg-bg-panel px-5 py-6">
        {loading ? (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 text-center">
            <OrrbitLogo size={56} className="rounded-xl" />
            <div>
              <h2 className="text-lg font-semibold text-content">{metadata?.name ?? "Orrbit"}</h2>
              <p className="mt-1 max-w-md text-sm text-content-muted">
                Team messaging for workspaces you host or join — channels, DMs, and operations in
                one desktop app.
              </p>
            </div>
            <p className="text-xs text-content-faint">
              Version {metadata?.version ?? "—"} ·{" "}
              {metadata?.isPackaged ? "Production" : "Development"} · {metadata?.platform}
            </p>
            <p className="text-xs text-content-muted">{hostingResponsibilityCopy(hostingMode)}</p>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <Button size="sm" onClick={() => setSettingsSection("management.updates")}>
                {t("settings.nav.updates", { defaultValue: "Updates" })}
              </Button>
              <Button size="sm" variant="subtle" onClick={() => setSettingsSection("help.center")}>
                Documentation
              </Button>
              <Button size="sm" variant="subtle" onClick={() => setSettingsSection("help.report")}>
                Support
              </Button>
            </div>
            <p className="mt-3 text-[11px] text-content-faint">
              {PUBLISHER_PLACEHOLDERS.copyright}
            </p>
          </div>
        )}
      </section>

      <SettingsSection
        title="Technical information"
        description="Safe details for support — no secrets."
      >
        <SettingsRow label="Details">
          <Button size="sm" variant="ghost" onClick={() => setTechOpen((open) => !open)}>
            {techOpen ? "Hide" : "Show"}
          </Button>
        </SettingsRow>
        {techOpen && metadata && (
          <>
            <SettingsRow label="Electron">{metadata.electronVersion}</SettingsRow>
            {activeConnection && (
              <SettingsRow label="Instance">
                {activeConnection.instanceName ?? "Orrbit"}
              </SettingsRow>
            )}
            <SettingsRow label="Copy technical information">
              <Button
                size="sm"
                variant="subtle"
                onClick={() => void copyTech().then(() => setCopied(true))}
              >
                {copied ? "Copied" : "Copy"}
              </Button>
            </SettingsRow>
            <SectionNavLink
              label={t("settings.nav.diagnostics", { defaultValue: "Diagnostics" })}
              onClick={() => setSettingsSection("management.diagnostics")}
            />
            <SectionNavLink
              label={t("settings.nav.legalInformation", { defaultValue: "Legal information" })}
              onClick={() => setSettingsSection("legal.information")}
            />
          </>
        )}
      </SettingsSection>
    </div>
  );
}

function LegalPageShell({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <SettingsSection title={title} description={description}>
      <div className="space-y-3 px-4 py-4 text-sm leading-relaxed text-content-muted">
        {children}
      </div>
    </SettingsSection>
  );
}

export function PrivacyPolicySection() {
  const activeConnection = useStartupStore((s) => s.activeConnection);
  const mode = detectHostingMode({
    isLocal: activeConnection?.isLocal,
    cloudHostingEnabled: isFeatureEnabled("cloudHosting"),
  });

  return (
    <LegalPageShell
      title="Privacy policy"
      description="How responsibilities are shared for personal and instance data."
    >
      <p>
        <strong className="text-content">Orrbit software publisher</strong> provides the
        application. {PUBLISHER_PLACEHOLDERS.name}
      </p>
      <p>
        <strong className="text-content">Central hosting</strong> (when used) handles service
        infrastructure and service-level data under that provider’s policy.
      </p>
      <p>
        <strong className="text-content">Self-hosted operators</strong> control retention,
        moderation, and instance-specific policies for data on their servers.
      </p>
      <p>
        <strong className="text-content">You</strong> control your account preferences, privacy
        settings, and content you post.
      </p>
      <p className="rounded-md border border-border bg-bg px-3 py-2 text-xs">
        {hostingResponsibilityCopy(mode, activeConnection?.instanceName)}
      </p>
      <p className="text-xs text-content-faint">
        This text is a product placeholder for professional legal review — not final counsel advice.
      </p>
    </LegalPageShell>
  );
}

export function TermsOfServiceSection() {
  return (
    <LegalPageShell
      title="Terms of service"
      description="Software use, hosted service, and instance rules."
    >
      <p>
        Use of the Orrbit software is governed by the software license and any publisher terms once
        configured.
      </p>
      <p>
        Use of a centrally hosted Orrbit service is governed by that service’s terms when provided.
      </p>
      <p>
        Self-hosted instances may define additional acceptable-use and membership rules set by the
        instance operator.
      </p>
      <p className="text-xs text-content-faint">
        Placeholder — replace with reviewed terms before production launch.
      </p>
    </LegalPageShell>
  );
}

export function OpenSourceLicensesSection() {
  const deps = useMemo(
    () => [
      { name: "Electron", license: "MIT" },
      { name: "React", license: "MIT" },
      { name: "Zustand", license: "MIT" },
      { name: "i18next", license: "MIT" },
      { name: "socket.io-client", license: "MIT" },
      { name: "Tailwind CSS", license: "MIT" },
    ],
    [],
  );

  return (
    <LegalPageShell
      title="Open-source licenses"
      description="Selected bundled dependencies. Full lockfile attribution ships with releases."
    >
      <ul className="space-y-2">
        {deps.map((dep) => (
          <li
            key={dep.name}
            className="flex justify-between gap-3 border-b border-border-subtle pb-2"
          >
            <span className="text-content">{dep.name}</span>
            <span className="text-xs text-content-faint">{dep.license}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-content-faint">
        Automated generation from package manifests can replace this curated list at release time.
      </p>
    </LegalPageShell>
  );
}

export function ThirdPartyNoticesSection() {
  return (
    <LegalPageShell title="Third-party notices" description="Bundled assets, fonts, and services.">
      <p>UI fonts and icon assets are used under their respective licenses.</p>
      <p>Emoji data may include third-party emoji datasets where bundled.</p>
      <p className="text-xs text-content-faint">
        Expand this list when shipping proprietary or attribution-required assets.
      </p>
    </LegalPageShell>
  );
}

export function LegalInformationSection() {
  const activeConnection = useStartupStore((s) => s.activeConnection);
  const mode = detectHostingMode({
    isLocal: activeConnection?.isLocal,
    cloudHostingEnabled: isFeatureEnabled("cloudHosting"),
  });

  return (
    <LegalPageShell
      title="Legal information"
      description="Publisher placeholders and hosting responsibility."
    >
      <p>
        <strong className="text-content">Publisher:</strong> {PUBLISHER_PLACEHOLDERS.name}
      </p>
      <p>
        <strong className="text-content">Contact:</strong> {PUBLISHER_PLACEHOLDERS.contact}
      </p>
      <p>
        <strong className="text-content">Copyright:</strong> {PUBLISHER_PLACEHOLDERS.copyright}
      </p>
      <p>
        <strong className="text-content">Software license:</strong>{" "}
        {PUBLISHER_PLACEHOLDERS.softwareLicense}
      </p>
      <p className="rounded-md border border-border bg-bg px-3 py-2 text-xs">
        {hostingResponsibilityCopy(mode, activeConnection?.instanceName)}
      </p>
      {mode === "self-hosted" && (
        <p className="text-xs">
          Instance operators can later configure their own privacy, terms, and contact links (URL
          validation required; no arbitrary HTML).
        </p>
      )}
    </LegalPageShell>
  );
}

export function ConnectionsSection() {
  return (
    <SettingsSection title="Connections" description="Third-party apps linked to your account.">
      <ComingLaterRow label="Connected apps" reason={featureReason("connectedApps")} />
    </SettingsSection>
  );
}

export function IntegrationsUnavailableSection() {
  return (
    <SettingsSection title="Integrations" description="Workspace integrations.">
      <ComingLaterRow label="Integrations" reason={featureReason("integrations")} />
    </SettingsSection>
  );
}
