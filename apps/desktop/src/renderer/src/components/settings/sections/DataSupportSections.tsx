import { formatAuditEvent, humanizeAction } from "@orrbit/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AppMetadata } from "../../../../../preload/bridge-types.js";
import {
  api,
  type OperationsBackup,
  type OperationsOverview,
  type OperationsReliabilityRun,
} from "../../../lib/api.js";
import { copyToClipboard } from "../../../lib/clipboard.js";
import { featureReason, isFeatureEnabled } from "../../../lib/feature-flags.js";
import { offlineAccountId } from "../../../lib/offline-account.js";
import {
  detectHostingMode,
  hostingResponsibilityCopy,
  PUBLISHER_PLACEHOLDERS,
} from "../../../settings/hosting-legal.js";
import { useAuthStore } from "../../../store/auth.js";
import { useSettingsStore } from "../../../store/settings.js";
import { useStartupStore } from "../../../store/startup.js";
import { useUiStore } from "../../../store/ui.js";
import { useWorkspaceSettingsStore } from "../../../store/workspaceSettings.js";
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
      description={t("settings.text.localDownloadPreferencesDataSaverLives")}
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
        label={t("settings.text.dataSaver")}
        description={t("settings.text.canonicalControlIsInMessagesAnd")}
        onClick={() => setSettingsSection("application.textMedia")}
      />
      <SectionNavLink
        label={t("settings.nav.backups", { defaultValue: "Backups" })}
        description={t("settings.text.instanceBackupsAreManagedDuringSetup")}
        onClick={() => setSettingsSection("data.backups")}
      />
      {/* Keep unused storage.dataSaver from being a second source of truth */}
      {storage.dataSaver ? (
        <ToggleRow
          label={t("settings.text.legacyStorageDataSaverFlag")}
          description={t("settings.text.deprecatedTurnOffUseMessagesAnd")}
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

  // Stable identity: the effect below depends on it, and a fresh function every render made the
  // dashboard refetch in an endless loop.
  const load = useCallback(async () => {
    const [nextOverview, nextBackups, nextReliability] = await Promise.all([
      api.getOperationsOverview(),
      api.listOperationsBackups(),
      api.listOperationsReliabilityResults(),
    ]);
    setOverview(nextOverview);
    setBackups(nextBackups.backups);
    setReliabilityRuns(nextReliability.runs);
  }, []);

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
      description={t("settings.text.infrastructureOperatorDashboardWorkspaceRolesDo")}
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
      <SettingsRow
        label={t("settings.text.overallSystem")}
        description={`Backend ${overview?.version ?? "—"}`}
      >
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
        label={t("settings.text.storage")}
        description={`${bytes(overview?.storage.freeBytes)} free of ${bytes(overview?.storage.totalBytes)}`}
      >
        {state(overview?.storage.ok)}
      </SettingsRow>
      <SettingsRow
        label={t("settings.text.serverResources")}
        description={`${overview?.resources?.cpuCount ?? "—"} CPU · load ${overview?.resources?.loadAverage[0]?.toFixed(2) ?? "—"} · ${bytes(overview?.resources?.memoryFreeBytes)} memory free`}
      >
        {bytes(overview?.resources?.processMemoryBytes)} API RSS
      </SettingsRow>
      <SettingsRow
        label={t("settings.text.websocketsAndJobs")}
        description={`${overview?.websocket.activeConnections ?? 0} connections · ${overview?.jobs.queued ?? 0} queued · ${overview?.jobs.failed ?? 0} failed`}
      >
        {overview?.jobs.failed ? "Attention" : "Healthy"}
      </SettingsRow>
      <SettingsRow
        label={t("settings.text.recoveryObjectives")}
        description={`Configured: RPO ${overview?.backup.configuredRpoHours ?? "—"} h, RTO ${overview?.backup.configuredRtoMinutes ?? "—"} min. Measured restore: ${overview?.backup.measuredRestoreMinutes ?? "not tested"} min.`}
      >
        {overview?.backup.offHostConfigured ? "Off-host configured" : "Off-host required"}
      </SettingsRow>
      <SettingsRow
        label={t("settings.text.latestValidBackup")}
        description={
          latest
            ? `${new Date(latest.createdAt).toLocaleString()} · ${bytes(latest.archiveSizeBytes)} · ${latest.kind}`
            : "No valid backup exists"
        }
      >
        {latest?.lastRestoreTest?.result === "passed" ? "Restore-tested" : "Verification required"}
      </SettingsRow>
      <SettingsRow
        label={t("settings.text.currentMigration")}
        description={
          overview?.migration
            ? `${overview.migration.name} · ${new Date(overview.migration.appliedAt).toLocaleString()}`
            : "No migration metadata"
        }
      >
        {overview?.synchronization.unpublished ?? 0} sync events pending
      </SettingsRow>
      <div className="border-b border-border px-4 py-4">
        <p className="mb-3 text-sm font-medium text-content">
          {t("settings.text.operatorReauthentication")}
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={t("settings.text.password")}
            className="h-10 rounded-md border border-border bg-bg px-3 text-sm text-content"
            aria-label={t("settings.text.operatorPassword")}
          />
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="2FA code (when enabled)"
            className="h-10 rounded-md border border-border bg-bg px-3 text-sm text-content"
            aria-label={t("settings.text.twoFactorCode")}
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
            {t("settings.text.createProtectedBackup")}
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
            {t("settings.text.verifyLatest")}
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
            {t("settings.text.isolatedRestoreTest")}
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
        <p className="mb-2 text-sm font-medium text-content">{t("settings.text.currentAlerts")}</p>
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
          <p className="text-xs text-content-muted">{t("settings.text.noActiveAlerts")}</p>
        )}
      </div>
      <div className="border-b border-border px-4 py-4">
        <p className="mb-2 text-sm font-medium text-content">
          {t("settings.text.reliabilityAndReleaseValidation")}
        </p>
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
                        {t("settings.text.sanitizedLog")}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-content-muted">
            {t("settings.text.noPersistedReliabilityRunIsAvailable")}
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
        label={t("settings.text.productionRestore")}
        description={t("settings.text.runTheHostRestoreCommandWhile")}
      >
        CLI only
      </SettingsRow>
      <SettingsRow
        label={t("settings.text.recentDeployments")}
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
        label={t("settings.text.activeIncidentsAndSanitizedErrors")}
        description={`${overview?.incidents?.map((incident) => incident.title).join(" · ") || "No active incidents"} · ${overview?.recentErrors?.length ?? 0} recent server errors`}
      >
        {t("settings.text.aggregateOnly")}
      </SettingsRow>
      <SettingsRow
        label={t("settings.text.backupHistory")}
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
        label={t("settings.text.privateData")}
        description={t("settings.text.metricsAndAlertsContainAggregateOperational")}
      >
        Sanitized
      </SettingsRow>
    </SettingsSection>
  );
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
    { value: "account", label: t("settings.text.account") },
    { value: "profile", label: t("settings.text.profile") },
    { value: "messages", label: t("settings.text.messages") },
    { value: "files", label: t("settings.text.files") },
    { value: "workspaces", label: t("settings.text.workspaces") },
    { value: "loginHistory", label: t("settings.text.loginHistory") },
  ] as const;

  const localExportAvailable = capabilities?.available.localJsonExport ?? true;

  return (
    <SettingsSection
      title={t("settings.nav.exportData", { defaultValue: "Export data" })}
      description={t("settings.text.downloadACopyOfYourOrrbit")}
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
          {t("settings.text.sectionsToInclude")}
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
          {t("settings.text.requestExport")}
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
          {t("settings.text.exportLocalDraftsAndQueue")}
        </Button>
      </div>
      {exportJobs.length === 0 ? (
        <p className="px-4 py-4 text-sm text-content-muted">{t("settings.text.noExportJobsYet")}</p>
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
        <ComingLaterRow
          label={t("settings.text.advancedExportFormats")}
          reason={featureReason("advancedExport")}
        />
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
      description={t("settings.text.documentationAndSupportResources")}
    >
      <SettingsRow
        label={t("settings.text.documentation")}
        description={t("settings.text.guidesAndRepository")}
      >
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
  const { t } = useTranslation();
  return (
    <SettingsSection
      title={t("settings.text.featureRequests")}
      description={t("settings.text.suggestImprovements")}
    >
      <ComingLaterRow
        label={t("settings.text.submitARequest")}
        reason={featureReason("featureRequests")}
      />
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
      description={t("settings.text.copyAReportToShareWith")}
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
            {t("settings.text.copyReport")}
          </Button>
          {sent && (
            <span className="text-xs text-content-muted">
              {t("settings.text.reportCopiedToTheClipboard")}
            </span>
          )}
        </div>
      </div>
      <SectionNavLink
        label={t("settings.nav.diagnostics", { defaultValue: "Diagnostics" })}
        description={t("settings.text.attachConnectionAndVersionDetailsFrom")}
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
      t("desktopSystems.diagnostics.desktopRuntime", { version: metadata.electronVersion }),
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
        title={t("settings.text.technicalInformation")}
        description={t("settings.text.safeDetailsForSupportNoSecrets")}
      >
        <SettingsRow label={t("settings.text.details")}>
          <Button size="sm" variant="ghost" onClick={() => setTechOpen((open) => !open)}>
            {techOpen ? "Hide" : "Show"}
          </Button>
        </SettingsRow>
        {techOpen && metadata && (
          <>
            <SettingsRow label={t("desktopSystems.diagnostics.desktopRuntimeLabel")}>
              {metadata.electronVersion}
            </SettingsRow>
            {activeConnection && (
              <SettingsRow label={t("settings.text.instance")}>
                {activeConnection.instanceName ?? "Orrbit"}
              </SettingsRow>
            )}
            <SettingsRow label={t("settings.text.copyTechnicalInformation")}>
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
  const { t } = useTranslation();
  const activeConnection = useStartupStore((s) => s.activeConnection);
  const mode = detectHostingMode({
    isLocal: activeConnection?.isLocal,
    cloudHostingEnabled: isFeatureEnabled("cloudHosting"),
  });

  return (
    <LegalPageShell
      title={t("settings.text.privacyPolicy")}
      description={t("settings.text.howResponsibilitiesAreSharedForPersonal")}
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
  const { t } = useTranslation();
  return (
    <LegalPageShell
      title={t("settings.text.termsOfService")}
      description={t("settings.text.softwareUseHostedServiceAndInstance")}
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
  const { t } = useTranslation();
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
      title={t("settings.text.openSourceLicenses")}
      description={t("settings.text.selectedBundledDependenciesFullLockfileAttribution")}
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
  const { t } = useTranslation();
  return (
    <LegalPageShell
      title={t("settings.text.thirdPartyNotices")}
      description={t("settings.text.bundledAssetsFontsAndServices")}
    >
      <p>UI fonts and icon assets are used under their respective licenses.</p>
      <p>Emoji data may include third-party emoji datasets where bundled.</p>
      <p className="text-xs text-content-faint">
        Expand this list when shipping proprietary or attribution-required assets.
      </p>
    </LegalPageShell>
  );
}

export function LegalInformationSection() {
  const { t } = useTranslation();
  const activeConnection = useStartupStore((s) => s.activeConnection);
  const mode = detectHostingMode({
    isLocal: activeConnection?.isLocal,
    cloudHostingEnabled: isFeatureEnabled("cloudHosting"),
  });

  return (
    <LegalPageShell
      title={t("settings.text.legalInformation")}
      description={t("settings.text.publisherPlaceholdersAndHostingResponsibility")}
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
  const { t } = useTranslation();
  return (
    <SettingsSection
      title={t("settings.text.connections")}
      description={t("settings.text.thirdPartyAppsLinkedToYour")}
    >
      <ComingLaterRow
        label={t("settings.text.connectedApps")}
        reason={featureReason("connectedApps")}
      />
    </SettingsSection>
  );
}

export function IntegrationsUnavailableSection() {
  const { t } = useTranslation();
  const openWorkspaceSettings = useWorkspaceSettingsStore((s) => s.openWorkspaceSettings);
  return (
    <SettingsSection
      title={t("workspaceSettings.integrations")}
      description={t("workspaceSettings.integrationsSettingsHint")}
    >
      <SettingsRow
        label={t("workspaceSettings.integrations")}
        description={t("workspaceSettings.integrationsDescription")}
      >
        <Button size="sm" onClick={() => openWorkspaceSettings("integrations")}>
          {t("workspaceSettings.integrationsOpen")}
        </Button>
      </SettingsRow>
    </SettingsSection>
  );
}
