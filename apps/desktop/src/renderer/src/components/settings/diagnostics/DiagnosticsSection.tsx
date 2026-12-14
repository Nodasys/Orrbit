import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  DesktopUpdateStatus,
  DiagnosticReport,
  DiagnosticsSnapshot,
  GlobalShortcutStatus,
  OfflineAccountState,
  RecoveryStatus,
} from "../../../../../preload/bridge-types.js";
import { cn } from "../../../lib/cn.js";
import { config } from "../../../lib/config.js";
import { type ConnectionSnapshot, connectionManager } from "../../../lib/connection-manager.js";
import { offlineAccountId } from "../../../lib/offline-account.js";
import { outbox } from "../../../lib/outbox.js";
import { voiceSessionManager } from "../../../lib/voice-session-manager.js";
import { useAppActivityStore } from "../../../store/app-activity.js";
import { useAuthStore } from "../../../store/auth.js";
import { useUiStore } from "../../../store/ui.js";
import { Button } from "../../ui/Button.js";
import { Icon, type IconName } from "../../ui/Icons.js";
import { ConfirmDialog, SectionNavLink } from "../SettingsControls.js";
import { formatDiagnosticBytes, formatDiagnosticTimestamp } from "./diagnostics-format.js";
import {
  buildDiagnosticsHealth,
  connectionPhaseLabelKey,
  type DiagnosticIssue,
  type DiagnosticIssueAction,
  type DiagnosticSeverity,
  severityIcon,
} from "./diagnostics-health.js";

type RunDiagnosticsState = "idle" | "running" | "success" | "partial" | "failure";
type RunDiagnosticsStep = "idle" | "connection" | "messages" | "storage" | "application" | "done";

function severityTone(severity: DiagnosticSeverity): string {
  switch (severity) {
    case "healthy":
      return "border-success/30 bg-success/10 text-success";
    case "informational":
      return "border-brand/30 bg-brand-muted/40 text-content";
    case "checking":
      return "border-border bg-bg-raised text-content-muted";
    case "warning":
      return "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300";
    case "error":
      return "border-danger/40 bg-danger/10 text-danger";
  }
}

function SeverityBadge({ severity, label }: { severity: DiagnosticSeverity; label: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium",
        severityTone(severity),
      )}
    >
      <Icon
        name={severityIcon(severity)}
        size={12}
        className={severity === "checking" ? "motion-safe:animate-spin" : undefined}
      />
      {label}
    </span>
  );
}

function DiagnosticsCard({
  title,
  description,
  children,
  className,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-lg border border-border bg-bg-panel", className)}>
      {(title || description) && (
        <header className="border-b border-border px-4 py-3">
          {title ? <h3 className="text-sm font-semibold text-content">{title}</h3> : null}
          {description ? <p className="mt-1 text-xs text-content-muted">{description}</p> : null}
        </header>
      )}
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

function DetailRow({
  label,
  value,
  description,
}: {
  label: string;
  value: ReactNode;
  description?: string;
}) {
  return (
    <div className="flex flex-col gap-1 border-b border-border py-2.5 last:border-b-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <p className="text-sm text-content">{label}</p>
        {description ? <p className="mt-0.5 text-xs text-content-muted">{description}</p> : null}
      </div>
      <div className="shrink-0 text-sm text-content-muted sm:max-w-[55%] sm:text-right">
        {value}
      </div>
    </div>
  );
}

function ToolRow({
  icon,
  title,
  description,
  action,
}: {
  icon: IconName;
  title: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-border py-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-bg text-content-muted">
          <Icon name={icon} size={16} />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-medium text-content">{title}</p>
          <p className="mt-0.5 text-xs text-content-muted">{description}</p>
        </div>
      </div>
      <div className="shrink-0">{action}</div>
    </div>
  );
}

export function DiagnosticsSection() {
  const { t, i18n } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const policy = useAppActivityStore((s) => s.policy);
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);

  const [snapshot, setSnapshot] = useState<DiagnosticsSnapshot | null>(null);
  const [loadingSnapshot, setLoadingSnapshot] = useState(true);
  const [connection, setConnection] = useState<ConnectionSnapshot>(connectionManager.getState());
  const [offline, setOffline] = useState<OfflineAccountState | null>(null);
  const [update, setUpdate] = useState<DesktopUpdateStatus | null>(null);
  const [shortcut, setShortcut] = useState<GlobalShortcutStatus | null>(null);
  const [recovery, setRecovery] = useState<RecoveryStatus | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [report, setReport] = useState<DiagnosticReport | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const [queueVersion, setQueueVersion] = useState(0);
  const [runState, setRunState] = useState<RunDiagnosticsState>("idle");
  const [runStep, setRunStep] = useState<RunDiagnosticsStep>("idle");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [confirmRepair, setConfirmRepair] = useState(false);
  const [repairBusy, setRepairBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState<DiagnosticIssueAction | "run" | null>(null);
  const testAbort = useRef<AbortController | null>(null);
  const advancedId = useId();

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoadingSnapshot(true);
      try {
        const [nextSnapshot, nextRecovery, nextUpdate, nextShortcut] = await Promise.all([
          window.orrbit.diagnostics.get(),
          window.orrbit.recovery.get(),
          window.orrbit.updates?.getStatus() ?? Promise.resolve(null),
          window.orrbit.globalShortcut.get(),
        ]);
        if (cancelled) return;
        setSnapshot(nextSnapshot);
        setRecovery(nextRecovery);
        setUpdate(nextUpdate);
        setShortcut(nextShortcut);
        if (user) {
          try {
            const nextOffline = await window.orrbit.offline.load(offlineAccountId(user.id));
            if (!cancelled) setOffline(nextOffline);
          } catch {
            if (!cancelled) setOffline(null);
          }
        } else {
          setOffline(null);
        }
      } finally {
        if (!cancelled) setLoadingSnapshot(false);
      }
    };
    void load();
    const stopConnection = connectionManager.subscribe(setConnection);
    const stopOutbox = outbox.subscribe(() => setQueueVersion((value) => value + 1));
    const stopShortcut = window.orrbit.globalShortcut.subscribe(setShortcut);
    const stopUpdate = window.orrbit.updates?.onProgress(setUpdate);
    return () => {
      cancelled = true;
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

  const health = useMemo(
    () =>
      buildDiagnosticsHealth({
        connection,
        messages: messageMetrics,
        snapshot,
        update,
        shortcut,
        loadingSnapshot,
      }),
    [connection, messageMetrics, snapshot, update, shortcut, loadingSnapshot],
  );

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

  const runConnectionTest = async (): Promise<boolean> => {
    testAbort.current?.abort();
    const controller = new AbortController();
    testAbort.current = controller;
    setLatency(null);
    const timeout = window.setTimeout(() => controller.abort(), 5_000);
    const started = performance.now();
    try {
      const response = await fetch(`${config.apiUrl}/health`, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!response.ok && response.status !== 503) throw new Error("unreachable");
      if (!controller.signal.aborted) {
        setLatency(Math.round(performance.now() - started));
      }
      return !controller.signal.aborted;
    } catch {
      if (controller.signal.aborted) return false;
      return false;
    } finally {
      window.clearTimeout(timeout);
      if (testAbort.current === controller) testAbort.current = null;
    }
  };

  const refreshSnapshot = async () => {
    const next = await window.orrbit.diagnostics.get();
    setSnapshot(next);
    return next;
  };

  const runDiagnostics = async () => {
    setActionBusy("run");
    setRunState("running");
    setFeedback(null);
    let connectionOk = false;
    let snapshotOk = false;
    try {
      setRunStep("connection");
      connectionOk = await runConnectionTest();

      setRunStep("messages");
      // Metrics come from live outbox/offline subscriptions — bump version to re-read.
      setQueueVersion((value) => value + 1);

      setRunStep("storage");
      setLoadingSnapshot(true);
      try {
        await refreshSnapshot();
        snapshotOk = true;
      } finally {
        setLoadingSnapshot(false);
      }

      setRunStep("application");
      const nextUpdate = (await window.orrbit.updates?.getStatus()) ?? null;
      setUpdate(nextUpdate);
      setRecovery(await window.orrbit.recovery.get());
      setShortcut(await window.orrbit.globalShortcut.get());

      setRunStep("done");
      if (connectionOk && snapshotOk) {
        setRunState("success");
        setFeedback(t("desktopSystems.diagnostics.run.success"));
      } else if (snapshotOk || connectionOk) {
        setRunState("partial");
        setFeedback(
          connectionOk
            ? t("desktopSystems.diagnostics.run.partialStorage")
            : t("desktopSystems.diagnostics.run.partialConnection"),
        );
      } else {
        setRunState("failure");
        setFeedback(t("desktopSystems.diagnostics.run.failure"));
      }
    } catch {
      setRunState("failure");
      setRunStep("done");
      setFeedback(t("desktopSystems.diagnostics.run.failure"));
    } finally {
      setActionBusy(null);
    }
  };

  const handleIssueAction = async (action: DiagnosticIssueAction) => {
    setActionBusy(action);
    setFeedback(null);
    try {
      if (action === "reconnect") {
        await connectionManager.recoverNow();
        setFeedback(t("desktopSystems.diagnostics.reconnectComplete"));
      } else if (action === "retryMessages") {
        const count = await outbox.retryAllFailed();
        setFeedback(t("desktopSystems.diagnostics.retried", { count }));
      } else if (action === "repairCaches") {
        setConfirmRepair(true);
      }
    } catch {
      setFeedback(t("desktopSystems.diagnostics.actionFailed"));
    } finally {
      if (action !== "repairCaches") setActionBusy(null);
      else setActionBusy(null);
    }
  };

  const confirmRepairCaches = async () => {
    setRepairBusy(true);
    try {
      await window.orrbit.diagnostics.repair("runtime-caches");
      await refreshSnapshot();
      setFeedback(t("desktopSystems.diagnostics.cacheRepaired"));
      setConfirmRepair(false);
    } catch {
      setFeedback(t("desktopSystems.diagnostics.actionFailed"));
    } finally {
      setRepairBusy(false);
    }
  };

  const severityLabel = (severity: DiagnosticSeverity) =>
    t(`desktopSystems.diagnostics.severity.${severity}`);

  const issueActionLabel = (action: DiagnosticIssueAction) => {
    if (action === "reconnect") return t("desktopSystems.diagnostics.reconnect");
    if (action === "retryMessages") return t("desktopSystems.diagnostics.retry");
    return t("desktopSystems.diagnostics.repair");
  };

  const runStepLabel =
    runState === "running"
      ? t(`desktopSystems.diagnostics.run.steps.${runStep}`)
      : runState === "success"
        ? t("desktopSystems.diagnostics.run.complete")
        : runState === "partial"
          ? t("desktopSystems.diagnostics.run.partial")
          : runState === "failure"
            ? t("desktopSystems.diagnostics.run.failed")
            : null;

  const usedBytes =
    snapshot == null
      ? null
      : (snapshot.storage.runtimeCacheBytes ?? 0) +
        (snapshot.storage.offlineStateBytes ?? 0) +
        (snapshot.storage.updateBytes ?? 0) +
        (snapshot.storage.mediaCacheBytes ?? 0) +
        (snapshot.storage.logBytes ?? 0);

  const renderIssue = (issue: DiagnosticIssue) => (
    <article
      key={issue.id}
      className={cn(
        "rounded-lg border px-4 py-3",
        issue.severity === "error"
          ? "border-danger/35 bg-danger/5"
          : "border-amber-500/35 bg-amber-500/5",
      )}
      role={issue.severity === "error" ? "alert" : "status"}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div
            className={cn(
              "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border",
              issue.severity === "error"
                ? "border-danger/30 bg-danger/10 text-danger"
                : "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300",
            )}
          >
            <Icon name={severityIcon(issue.severity)} size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-content">
              {t(issue.titleKey, issue.detailParams)}
            </p>
            <p className="mt-1 text-xs text-content-muted">
              {t(issue.detailKey, issue.detailParams)}
            </p>
          </div>
        </div>
        {issue.action ? (
          <Button
            size="sm"
            variant="subtle"
            loading={actionBusy === issue.action}
            onClick={() => void handleIssueAction(issue.action!)}
          >
            {issueActionLabel(issue.action)}
          </Button>
        ) : null}
      </div>
    </article>
  );

  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h2 className="text-base font-semibold text-content">
          {t("desktopSystems.diagnostics.title")}
        </h2>
        <p className="text-sm text-content-muted">{t("desktopSystems.diagnostics.description")}</p>
      </header>

      <DiagnosticsCard className="overflow-hidden">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div
              className={cn(
                "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border",
                severityTone(health.overall),
              )}
              aria-hidden="true"
            >
              <Icon
                name={severityIcon(health.overall)}
                size={22}
                className={health.overall === "checking" ? "motion-safe:animate-spin" : undefined}
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p
                  className="text-base font-semibold text-content"
                  role="status"
                  aria-live="polite"
                >
                  {t(health.titleKey)}
                </p>
                <SeverityBadge severity={health.overall} label={severityLabel(health.overall)} />
              </div>
              <p className="mt-1 text-sm text-content-muted">{t(health.detailKey)}</p>
              {runStepLabel ? (
                <p className="mt-2 text-xs text-content-faint" aria-live="polite">
                  {runStepLabel}
                  {latency !== null && runState !== "running"
                    ? ` · ${t("desktopSystems.diagnostics.latency", { value: latency })}`
                    : null}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              variant="primary"
              loading={runState === "running"}
              onClick={() => void runDiagnostics()}
            >
              {t("desktopSystems.diagnostics.run.action")}
            </Button>
            {runState === "running" ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  testAbort.current?.abort();
                  setFeedback(t("desktopSystems.diagnostics.testCancelled"));
                }}
              >
                {t("desktopSystems.diagnostics.cancelTest")}
              </Button>
            ) : null}
          </div>
        </div>
      </DiagnosticsCard>

      {health.issues.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-content">
            {t("desktopSystems.diagnostics.issues.title")}
          </h3>
          <div className="flex flex-col gap-2">{health.issues.map(renderIssue)}</div>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        {health.categories.map((category) => {
          const detailParams =
            category.id === "storage" && category.detailParams?.usedBytes !== undefined
              ? {
                  ...category.detailParams,
                  used: formatDiagnosticBytes(Number(category.detailParams.usedBytes)),
                }
              : category.detailParams;
          const translatedParams = detailParams
            ? {
                ...detailParams,
                ...(typeof detailParams.channel === "string"
                  ? {
                      channel: t(`desktopSystems.diagnostics.channels.${detailParams.channel}`, {
                        defaultValue: String(detailParams.channel),
                      }),
                    }
                  : {}),
              }
            : undefined;
          return (
            <article
              key={category.id}
              className="rounded-lg border border-border bg-bg-panel px-4 py-3"
            >
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-bg text-content-muted">
                  <Icon name={category.icon} size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-content">
                      {t(`desktopSystems.diagnostics.category.${category.id}.label`)}
                    </p>
                    <SeverityBadge
                      severity={category.severity}
                      label={severityLabel(category.severity)}
                    />
                  </div>
                  <p className="mt-1 text-sm font-semibold text-content">
                    {t(category.statusKey, translatedParams)}
                  </p>
                  <p className="mt-0.5 text-xs text-content-muted">
                    {t(category.detailKey, translatedParams)}
                  </p>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <DiagnosticsCard
        title={t("desktopSystems.diagnostics.tools.title")}
        description={t("desktopSystems.diagnostics.tools.description")}
      >
        <ToolRow
          icon="refresh"
          title={t("desktopSystems.diagnostics.reconnect")}
          description={t("desktopSystems.diagnostics.reconnectDescription")}
          action={
            <Button
              size="sm"
              variant="subtle"
              loading={actionBusy === "reconnect"}
              onClick={() => void handleIssueAction("reconnect")}
            >
              {t("desktopSystems.diagnostics.reconnect")}
            </Button>
          }
        />
        <ToolRow
          icon="send"
          title={t("desktopSystems.diagnostics.retryFailed")}
          description={t("desktopSystems.diagnostics.tools.retryDescription")}
          action={
            <Button
              size="sm"
              variant="subtle"
              disabled={messageMetrics.failed === 0}
              loading={actionBusy === "retryMessages"}
              onClick={() => void handleIssueAction("retryMessages")}
            >
              {t("desktopSystems.diagnostics.retry")}
            </Button>
          }
        />
        <ToolRow
          icon="reset"
          title={t("desktopSystems.diagnostics.repairCaches")}
          description={t("desktopSystems.diagnostics.repairCachesDescription")}
          action={
            <Button size="sm" variant="subtle" onClick={() => setConfirmRepair(true)}>
              {t("desktopSystems.diagnostics.repair")}
            </Button>
          }
        />
        <ToolRow
          icon="wifi"
          title={t("desktopSystems.diagnostics.connectionTest")}
          description={t("desktopSystems.diagnostics.connectionTestDescription")}
          action={
            <Button
              size="sm"
              variant="subtle"
              loading={runState === "running" && runStep === "connection"}
              onClick={() =>
                void runConnectionTest().then((ok) =>
                  setFeedback(
                    ok
                      ? t("desktopSystems.diagnostics.testComplete")
                      : t("desktopSystems.diagnostics.testFailed"),
                  ),
                )
              }
            >
              {latency === null
                ? t("desktopSystems.diagnostics.runTest")
                : t("desktopSystems.diagnostics.latency", { value: latency })}
            </Button>
          }
        />
        <ToolRow
          icon="folder"
          title={t("desktopSystems.diagnostics.logs")}
          description={t("desktopSystems.diagnostics.tools.logsDescription")}
          action={
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="subtle"
                onClick={() =>
                  void window.orrbit.diagnostics
                    .openLogs()
                    .catch(() => setFeedback(t("desktopSystems.diagnostics.actionFailed")))
                }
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
                    .catch(() => setFeedback(t("desktopSystems.diagnostics.actionFailed")))
                }
              >
                {t("desktopSystems.diagnostics.clearOldLogs")}
              </Button>
            </div>
          }
        />
        <ToolRow
          icon="activity"
          title={
            recovery?.safeMode
              ? t("desktopSystems.diagnostics.restartNormal")
              : t("desktopSystems.diagnostics.restartSafe")
          }
          description={
            recovery?.safeMode
              ? t("desktopSystems.diagnostics.tools.restartNormalDescription")
              : t("desktopSystems.diagnostics.tools.restartSafeDescription")
          }
          action={
            <Button
              size="sm"
              variant="subtle"
              onClick={() =>
                void (
                  recovery?.safeMode
                    ? window.orrbit.recovery.restartNormal()
                    : window.orrbit.recovery.restartSafeOnce()
                ).catch(() => setFeedback(t("desktopSystems.diagnostics.actionFailed")))
              }
            >
              {t("desktopSystems.diagnostics.restart")}
            </Button>
          }
        />
        <ToolRow
          icon="info"
          title={
            snapshot?.logging.verboseUntil
              ? t("desktopSystems.diagnostics.disableVerbose")
              : t("desktopSystems.diagnostics.enableVerbose")
          }
          description={t("desktopSystems.diagnostics.tools.verboseDescription")}
          action={
            <Button
              size="sm"
              variant="subtle"
              onClick={() =>
                void window.orrbit.diagnostics
                  .setVerbose(!snapshot?.logging.verboseUntil)
                  .then(() => refreshSnapshot())
                  .then(() =>
                    setFeedback(
                      snapshot?.logging.verboseUntil
                        ? t("desktopSystems.diagnostics.verboseDisabled")
                        : t("desktopSystems.diagnostics.verboseEnabled"),
                    ),
                  )
                  .catch(() => setFeedback(t("desktopSystems.diagnostics.actionFailed")))
              }
            >
              {snapshot?.logging.verboseUntil
                ? t("desktopSystems.diagnostics.disableVerbose")
                : t("desktopSystems.diagnostics.enableVerbose")}
            </Button>
          }
        />
      </DiagnosticsCard>

      <div className="rounded-lg border border-border bg-bg-panel">
        <button
          type="button"
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 focus-visible:ring-inset"
          aria-expanded={advancedOpen}
          aria-controls={advancedId}
          onClick={() => setAdvancedOpen((open) => !open)}
        >
          <div>
            <p className="text-sm font-semibold text-content">
              {t("desktopSystems.diagnostics.advanced.title")}
            </p>
            <p className="mt-0.5 text-xs text-content-muted">
              {t("desktopSystems.diagnostics.advanced.summary")}
            </p>
          </div>
          <Icon
            name="chevron"
            size={16}
            className={cn(
              "shrink-0 text-content-muted transition-transform",
              advancedOpen ? "rotate-90" : "",
            )}
          />
        </button>
        {advancedOpen ? (
          <div id={advancedId} className="border-t border-border px-4 pb-2">
            <h4 className="pt-3 text-xs font-semibold uppercase tracking-wide text-content-faint">
              {t("desktopSystems.diagnostics.application")}
            </h4>
            <DetailRow
              label={t("desktopSystems.diagnostics.version")}
              value={
                snapshot
                  ? `${snapshot.application.version} · ${t(
                      `desktopSystems.diagnostics.channels.${snapshot.application.channel}`,
                      { defaultValue: snapshot.application.channel },
                    )}`
                  : t("desktopSystems.status.unavailable")
              }
            />
            <DetailRow
              label={t("desktopSystems.diagnostics.environment")}
              value={
                snapshot
                  ? `${snapshot.application.operatingSystem} · ${t("desktopSystems.diagnostics.desktopRuntime", { version: snapshot.application.electronVersion })}`
                  : t("desktopSystems.status.unavailable")
              }
            />
            <DetailRow
              label={t("desktopSystems.diagnostics.runtime")}
              value={
                snapshot
                  ? t("desktopSystems.diagnostics.advanced.runtimeValue", {
                      mode: t(
                        `desktopSystems.diagnostics.activity.${snapshot.application.backgroundMode}`,
                      ),
                      uptime: snapshot.application.uptimeSeconds,
                      health: snapshot.application.safeMode
                        ? t("desktopSystems.status.safeMode")
                        : t("desktopSystems.status.healthy"),
                    })
                  : t("desktopSystems.status.unavailable")
              }
            />

            <h4 className="pt-3 text-xs font-semibold uppercase tracking-wide text-content-faint">
              {t("desktopSystems.diagnostics.connection")}
            </h4>
            <DetailRow
              label={t("desktopSystems.diagnostics.connectionState")}
              value={t("desktopSystems.diagnostics.advanced.connectionValue", {
                phase: t(connectionPhaseLabelKey(connection.phase)),
                api: connection.apiReachable
                  ? t("desktopSystems.diagnostics.advanced.apiConnected")
                  : t("desktopSystems.diagnostics.advanced.apiUnavailable"),
                realtime: connection.socketConnected
                  ? t("desktopSystems.diagnostics.advanced.realtimeConnected")
                  : t("desktopSystems.diagnostics.advanced.realtimeUnavailable"),
              })}
            />
            <DetailRow
              label={t("desktopSystems.diagnostics.synchronization")}
              value={
                connection.lastSyncAt
                  ? formatDiagnosticTimestamp(connection.lastSyncAt, i18n.language)
                  : t("desktopSystems.status.unavailable")
              }
            />
            <DetailRow
              label={t("desktopSystems.diagnostics.connectionTest")}
              value={
                latency === null
                  ? t("desktopSystems.status.unavailable")
                  : t("desktopSystems.diagnostics.latency", { value: latency })
              }
            />

            <h4 className="pt-3 text-xs font-semibold uppercase tracking-wide text-content-faint">
              {t("desktopSystems.diagnostics.messages")}
            </h4>
            <DetailRow
              label={t("desktopSystems.diagnostics.delivery")}
              value={t("desktopSystems.diagnostics.deliveryCounts", messageMetrics)}
            />
            <DetailRow
              label={t("desktopSystems.diagnostics.localState")}
              description={t("desktopSystems.diagnostics.noPrivateContent")}
              value={t("desktopSystems.diagnostics.localCounts", messageMetrics)}
            />

            <h4 className="pt-3 text-xs font-semibold uppercase tracking-wide text-content-faint">
              {t("desktopSystems.diagnostics.storage")}
            </h4>
            <DetailRow
              label={t("desktopSystems.diagnostics.cacheUsage")}
              value={
                snapshot
                  ? t("desktopSystems.diagnostics.storageCounts", {
                      cache: formatDiagnosticBytes(snapshot.storage.runtimeCacheBytes),
                      offline: formatDiagnosticBytes(snapshot.storage.offlineStateBytes),
                      updates: formatDiagnosticBytes(snapshot.storage.updateBytes),
                    })
                  : t("desktopSystems.status.unavailable")
              }
            />
            <DetailRow
              label={t("desktopSystems.diagnostics.advanced.totalLocal")}
              value={formatDiagnosticBytes(usedBytes)}
            />
            <DetailRow
              label={t("desktopSystems.diagnostics.diskAvailable")}
              value={formatDiagnosticBytes(snapshot?.storage.availableDiskBytes ?? null)}
            />
            <DetailRow
              label={t("desktopSystems.diagnostics.unsupportedLocalSystems")}
              value={t("desktopSystems.diagnostics.advanced.localSystemsUnavailable")}
            />

            <h4 className="pt-3 text-xs font-semibold uppercase tracking-wide text-content-faint">
              {t("desktopSystems.diagnostics.updatesBackground")}
            </h4>
            <DetailRow
              label={t("desktopSystems.diagnostics.updateState")}
              value={
                update
                  ? t("desktopSystems.diagnostics.advanced.updateValue", {
                      lifecycle: t(
                        `desktopSystems.diagnostics.updateLifecycle.${update.lifecycle}`,
                      ),
                      checked: update.lastCheckedAt
                        ? formatDiagnosticTimestamp(update.lastCheckedAt, i18n.language)
                        : t("desktopSystems.status.notConfigured"),
                    })
                  : t("desktopSystems.status.unavailable")
              }
            />
            <DetailRow
              label={t("desktopSystems.diagnostics.backgroundState")}
              value={
                snapshot
                  ? t("desktopSystems.diagnostics.advanced.backgroundValue", {
                      mode: t(
                        `desktopSystems.diagnostics.activity.${snapshot.application.backgroundMode}`,
                      ),
                      tray: snapshot.background.trayEnabled
                        ? t("desktopSystems.status.enabled")
                        : t("desktopSystems.status.disabled"),
                      privacy: t(
                        `desktopSystems.diagnostics.privacy.${snapshot.background.privacy}`,
                      ),
                    })
                  : t("desktopSystems.status.unavailable")
              }
            />
            <DetailRow
              label={t("desktopSystems.diagnostics.resourcePolicy")}
              value={
                policy.reasonCodes.length > 0
                  ? policy.reasonCodes
                      .map((code) =>
                        t(`desktopSystems.diagnostics.policyReasons.${code}`, {
                          defaultValue: code.replaceAll("_", " "),
                        }),
                      )
                      .join(", ")
                  : t("desktopSystems.status.active")
              }
            />
            <DetailRow
              label={t("desktopSystems.diagnostics.globalShortcut")}
              value={
                shortcut
                  ? t("desktopSystems.diagnostics.advanced.shortcutValue", {
                      accelerator: shortcut.accelerator,
                      reason: t(`desktopSystems.shortcut.reasons.${shortcut.reason}`, {
                        defaultValue: shortcut.reason,
                      }),
                    })
                  : t("desktopSystems.status.unavailable")
              }
            />
          </div>
        ) : null}
      </div>

      <DiagnosticsCard
        title={t("desktopSystems.diagnostics.support.title")}
        description={t("desktopSystems.diagnostics.support.description")}
      >
        <p className="mb-3 text-xs text-content-muted">
          {t("desktopSystems.diagnostics.support.privacy")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="subtle"
            onClick={() =>
              void window.orrbit.diagnostics
                .previewReport(reportSummary())
                .then(setReport)
                .catch(() => setFeedback(t("desktopSystems.diagnostics.actionFailed")))
            }
          >
            {t("desktopSystems.diagnostics.preview")}
          </Button>
          <Button
            size="sm"
            variant="subtle"
            onClick={() =>
              void window.orrbit.diagnostics
                .exportReport(reportSummary())
                .then(() => setFeedback(t("desktopSystems.diagnostics.support.exported")))
                .catch(() => setFeedback(t("desktopSystems.diagnostics.actionFailed")))
            }
          >
            {t("desktopSystems.diagnostics.exportAction")}
          </Button>
        </div>
        {report ? (
          <details className="mt-3 rounded-md border border-border bg-bg px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium text-content">
              {t("desktopSystems.diagnostics.previewTitle")}
            </summary>
            <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap text-[11px] text-content-muted">
              {JSON.stringify(report, null, 2)}
            </pre>
          </details>
        ) : null}
      </DiagnosticsCard>

      {feedback ? (
        <p className="text-xs text-content-muted" role="status" aria-live="polite">
          {feedback}
        </p>
      ) : null}

      <div className="overflow-hidden rounded-lg border border-border bg-bg-panel">
        <SectionNavLink
          label={t("settings.nav.advanced", { defaultValue: "Advanced" })}
          description={t("desktopSystems.diagnostics.advancedDescription")}
          onClick={() => setSettingsSection("application.advanced")}
        />
        <SectionNavLink
          label={t("settings.nav.reportProblem", { defaultValue: "Report a problem" })}
          onClick={() => setSettingsSection("help.report")}
        />
      </div>

      <ConfirmDialog
        open={confirmRepair}
        title={t("desktopSystems.diagnostics.repairCaches")}
        description={t("desktopSystems.diagnostics.repairCachesConfirm")}
        confirmLabel={t("desktopSystems.diagnostics.repair")}
        cancelLabel={t("common.cancel")}
        loading={repairBusy}
        onConfirm={() => void confirmRepairCaches()}
        onCancel={() => setConfirmRepair(false)}
      />
    </section>
  );
}
