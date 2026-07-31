import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  UpdateAvailabilityDTO,
  UpdateConfigDTO,
  UpdateHistoryEntryDTO,
  UpdateProgressDTO,
} from "@orrbit/shared";
import { UPDATE_CHANNELS } from "@orrbit/shared";
import type {
  DesktopInstallBehavior,
  DesktopUpdateChannel,
  DesktopUpdateHistoryEntry,
  DesktopUpdateStatus,
} from "../../../../../preload/bridge-types.js";
import { api, ApiError } from "../../../lib/api.js";
import { socketManager } from "../../../lib/socket.js";
import {
  selectAllowsNonessentialPolling,
  useAppActivityStore,
} from "../../../store/app-activity.js";
import { Button } from "../../ui/Button.js";
import { Spinner } from "../../ui/Spinner.js";
import {
  ConfirmDialog,
  SettingsRow,
  SettingsSection,
  SelectRow,
  ToggleRow,
} from "../SettingsControls.js";

const ACTIVE_STATES = new Set([
  "preparing",
  "creating_backup",
  "downloading",
  "verifying",
  "installing",
  "restarting",
  "validating",
  "rollback_started",
]);

const INSTALL_BEHAVIORS: DesktopInstallBehavior[] = ["ask", "on_close", "on_restart", "when_idle"];

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes) return "—";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function emptyDesktopStatus(version: string, isPackaged: boolean): DesktopUpdateStatus {
  return {
    currentVersion: version,
    channel: "stable",
    latestVersion: null,
    updateAvailable: false,
    lastCheckedAt: null,
    releaseNotes: null,
    downloadUrl: null,
    canInstall: false,
    unavailableReason: isPackaged ? "feed_unconfigured" : "dev_build",
    feedConfigured: false,
    isPackaged,
    preferences: {
      autoCheck: true,
      autoDownload: true,
      installBehavior: "ask",
      downloadOnMetered: false,
      downloadOnBattery: false,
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
  };
}

function DesktopApplicationUpdates() {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<DesktopUpdateStatus | null>(null);
  const [history, setHistory] = useState<DesktopUpdateHistoryEntry[]>([]);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [bridgeReady, setBridgeReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [channelConfirm, setChannelConfirm] = useState<DesktopUpdateChannel | null>(null);

  const desktopUpdates = window.orrbit.updates;

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const metadata = await window.orrbit.app.metadata();
      setAppVersion(metadata.version);

      if (!desktopUpdates) {
        setBridgeReady(false);
        setStatus(emptyDesktopStatus(metadata.version, metadata.isPackaged));
        setHistory([]);
        return;
      }

      setBridgeReady(true);
      const [nextStatus, nextHistory] = await Promise.all([
        desktopUpdates.getStatus(),
        desktopUpdates.getHistory(),
      ]);
      setStatus(nextStatus);
      setAppVersion(nextStatus.currentVersion);
      setHistory(nextHistory);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("updates.app.errors.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [desktopUpdates, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!desktopUpdates?.onProgress) return;
    return desktopUpdates.onProgress((next) => {
      setStatus(next);
      setAppVersion(next.currentVersion);
    });
  }, [desktopUpdates]);

  const patchPreferences = async (patch: Partial<DesktopUpdateStatus["preferences"]>) => {
    if (!desktopUpdates) {
      setError(t("updates.app.errors.bridgeMissing"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await desktopUpdates.setPreferences(patch);
      setStatus(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("updates.app.errors.configFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleCheck = async () => {
    if (!desktopUpdates) {
      setError(t("updates.app.errors.bridgeMissing"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await desktopUpdates.check();
      setStatus(next);
      setAppVersion(next.currentVersion);
      setHistory(await desktopUpdates.getHistory());
    } catch (err) {
      setError(err instanceof Error ? err.message : t("updates.app.errors.checkFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async () => {
    if (!desktopUpdates) {
      setError(t("updates.app.errors.bridgeMissing"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await desktopUpdates.download();
      setStatus(next);
      setHistory(await desktopUpdates.getHistory());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t("updates.app.errors.downloadFailed", {
              defaultValue: "Could not download the application update.",
            }),
      );
    } finally {
      setBusy(false);
    }
  };

  const applyChannel = async (channel: DesktopUpdateChannel) => {
    if (!desktopUpdates) return;
    setBusy(true);
    setError(null);
    try {
      const next = await desktopUpdates.setChannel(channel);
      setStatus(next);
      const checked = await desktopUpdates.check();
      setStatus(checked);
      setHistory(await desktopUpdates.getHistory());
    } catch (err) {
      setError(err instanceof Error ? err.message : t("updates.app.errors.configFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleChannelChange = (channel: DesktopUpdateChannel) => {
    if (!desktopUpdates || !status) return;
    if (channel === status.channel) return;
    if (status.channel === "stable" && channel !== "stable") {
      setChannelConfirm(channel);
      return;
    }
    void applyChannel(channel);
  };

  const handleInstall = async () => {
    if (!desktopUpdates) return;
    setConfirmOpen(false);
    setBusy(true);
    setError(null);
    try {
      const next = await desktopUpdates.install();
      setStatus(next);
      setHistory(await desktopUpdates.getHistory());
    } catch (err) {
      setError(err instanceof Error ? err.message : t("updates.app.errors.installFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleScheduleInstall = async (mode: DesktopInstallBehavior) => {
    if (!desktopUpdates) return;
    setBusy(true);
    setError(null);
    try {
      const next = await desktopUpdates.scheduleInstall(mode);
      setStatus(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("updates.app.errors.installFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleRestart = async () => {
    if (!desktopUpdates) {
      setError(t("updates.app.errors.bridgeMissing"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await desktopUpdates.relaunch();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("updates.app.errors.restartFailed"));
      setBusy(false);
    }
  };

  const handleRollback = async () => {
    if (!desktopUpdates) return;
    setBusy(true);
    setError(null);
    try {
      await desktopUpdates.rollback();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rollback failed");
      setBusy(false);
    }
  };

  const displayedVersion = status?.currentVersion ?? appVersion ?? "—";
  const prefs = status?.preferences;
  const downloading =
    status?.downloadPhase === "downloading" || status?.downloadPhase === "verifying";
  const downloadFailed = status?.downloadPhase === "failed";

  const unavailableHint = !bridgeReady
    ? t("updates.app.hints.bridgeMissing")
    : status?.unavailableReason === "dev_build"
      ? t("updates.app.hints.devBuild")
      : status?.unavailableReason === "feed_unconfigured"
        ? t("updates.app.hints.feedUnconfigured")
        : status?.unavailableReason === "trust_unconfigured"
          ? "Updates are disabled until a release signing public key is configured."
          : status?.unavailableReason === "up_to_date" && status.lastCheckedAt
            ? t("updates.app.hints.upToDate")
            : null;

  if (loading && !status && !appVersion) {
    return (
      <div className="flex justify-center py-8">
        <Spinner />
      </div>
    );
  }

  return (
    <>
      <SettingsSection title={t("updates.app.title")} description={t("updates.app.description")}>
        <SettingsRow label={t("updates.currentVersion")}>
          <span className="text-sm text-content">{displayedVersion}</span>
        </SettingsRow>
        {status && bridgeReady && (
          <>
            <SelectRow
              label={t("updates.channel")}
              description={t(`updates.app.channelHint.${status.channel}`)}
              value={status.channel}
              options={UPDATE_CHANNELS.map((channel) => ({
                value: channel,
                label: t(`updates.channels.${channel}`),
              }))}
              onChange={(value) => handleChannelChange(value as DesktopUpdateChannel)}
              disabled={busy}
            />
            {status.channel === "development" && (
              <p className="border-t border-warning/40 bg-warning/10 px-4 py-3 text-sm text-content">
                {t("updates.app.internalWarning")}
              </p>
            )}
          </>
        )}
        <SettingsRow label={t("updates.latestVersion")}>
          <span className="text-sm text-content">
            {status?.latestVersion ?? t("updates.notCheckedYet")}
          </span>
        </SettingsRow>
        {status?.lastCheckedAt && (
          <SettingsRow label={t("updates.lastChecked")}>
            <span className="text-sm text-content-muted">
              {new Date(status.lastCheckedAt).toLocaleString(i18n.language)}
            </span>
          </SettingsRow>
        )}

        {status && bridgeReady && prefs && (
          <>
            <ToggleRow
              label={t("updates.app.preferences.autoCheck", {
                defaultValue: "Check automatically",
              })}
              description={t("updates.app.preferences.autoCheckHint", {
                defaultValue:
                  "Look for updates after startup and every few hours while Orrbit is open.",
              })}
              checked={prefs.autoCheck}
              disabled={busy}
              onChange={(autoCheck) => void patchPreferences({ autoCheck })}
            />
            <ToggleRow
              label={t("updates.app.preferences.autoDownload", {
                defaultValue: "Automatically download updates",
              })}
              description={t("updates.app.preferences.autoDownloadHint", {
                defaultValue:
                  "Download verified packages in the background. Does not install them.",
              })}
              checked={prefs.autoDownload}
              disabled={busy}
              onChange={(autoDownload) => void patchPreferences({ autoDownload })}
            />
            <ToggleRow
              label={t("updates.app.preferences.downloadOnMetered", {
                defaultValue: "Download updates on metered connections",
              })}
              checked={prefs.downloadOnMetered}
              disabled={busy}
              onChange={(downloadOnMetered) => void patchPreferences({ downloadOnMetered })}
            />
            <ToggleRow
              label={t("updates.app.preferences.downloadOnBattery", {
                defaultValue: "Download updates while using battery power",
              })}
              checked={prefs.downloadOnBattery}
              disabled={busy}
              onChange={(downloadOnBattery) => void patchPreferences({ downloadOnBattery })}
            />
            <SelectRow
              label={t("updates.app.preferences.installBehavior", {
                defaultValue: "Install behavior",
              })}
              description={t("updates.app.preferences.installBehaviorHint", {
                defaultValue:
                  "How Orrbit applies a downloaded update. Ask before installing is the default.",
              })}
              value={prefs.installBehavior}
              options={INSTALL_BEHAVIORS.map((behavior) => ({
                value: behavior,
                label: t(`updates.app.installBehaviors.${behavior}`, {
                  defaultValue:
                    behavior === "ask"
                      ? "Ask before installing"
                      : behavior === "on_close"
                        ? "Install when Orrbit closes"
                        : behavior === "on_restart"
                          ? "Install on next restart"
                          : "Install when idle",
                }),
              }))}
              onChange={(value) =>
                void patchPreferences({ installBehavior: value as DesktopInstallBehavior })
              }
              disabled={busy}
            />
          </>
        )}

        {status && downloading && (
          <div className="border-t border-border px-4 py-4">
            <h3 className="text-sm font-medium text-content">
              {t(`updates.app.downloadPhase.${status.downloadPhase}`, {
                defaultValue:
                  status.downloadPhase === "verifying"
                    ? "Verifying update…"
                    : "Downloading update…",
              })}
            </h3>
            <div className="mt-3">
              <div className="h-2 overflow-hidden rounded-full bg-bg-raised">
                <div
                  className="h-full bg-brand transition-all"
                  style={{ width: `${status.downloadPercent ?? 0}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-content-muted">
                {formatBytes(status.downloadBytes)} / {formatBytes(status.downloadTotalBytes)}
              </p>
            </div>
          </div>
        )}

        {status?.readyToInstall && (
          <p className="border-t border-border px-4 py-3 text-sm text-success">
            {t("updates.app.readyToInstall", {
              defaultValue: "An Orrbit update is ready to install.",
            })}
          </p>
        )}
        {status?.awaitingStartupHealth && (
          <p className="border-t border-border px-4 py-3 text-sm text-content-muted">
            This version is awaiting startup health validation.
          </p>
        )}

        {status?.pendingInstallMode && (
          <SettingsRow
            label={t("updates.app.scheduledInstall", {
              defaultValue: "Scheduled installation",
            })}
          >
            <span className="text-sm text-content-muted">
              {t(`updates.app.installBehaviors.${status.pendingInstallMode}`, {
                defaultValue: status.pendingInstallMode,
              })}
            </span>
          </SettingsRow>
        )}

        {unavailableHint && (
          <p className="border-t border-border px-4 py-3 text-sm text-content-muted">
            {unavailableHint}
          </p>
        )}
        {status?.lastError && (
          <p className="border-t border-border px-4 py-3 text-sm text-danger">{status.lastError}</p>
        )}
        {status?.releaseNotes && (
          <div className="border-t border-border px-4 py-4">
            <h3 className="text-sm font-medium text-content">{t("updates.releaseNotes")}</h3>
            <pre className="mt-2 whitespace-pre-wrap rounded-md border border-border bg-bg px-3 py-3 text-xs text-content-muted">
              {status.releaseNotes}
            </pre>
          </div>
        )}
        <div className="flex flex-wrap gap-2 border-t border-border px-4 py-4">
          <Button
            size="sm"
            loading={busy}
            disabled={!bridgeReady}
            onClick={() => void handleCheck()}
          >
            {t("updates.actions.check")}
          </Button>
          {status?.updateAvailable && !status.readyToInstall && bridgeReady && !downloading && (
            <Button
              size="sm"
              variant="primary"
              loading={busy}
              onClick={() => void handleDownload()}
            >
              {t("updates.app.actions.download", { defaultValue: "Download" })}
            </Button>
          )}
          {downloadFailed && bridgeReady && (
            <Button size="sm" loading={busy} onClick={() => void handleDownload()}>
              {t("updates.app.actions.retryDownload", { defaultValue: "Retry download" })}
            </Button>
          )}
          {status?.readyToInstall && bridgeReady && (
            <Button size="sm" variant="primary" onClick={() => setConfirmOpen(true)}>
              {t("updates.actions.install")}
            </Button>
          )}
          {status?.rollbackAvailable && bridgeReady && (
            <Button size="sm" variant="subtle" loading={busy} onClick={() => void handleRollback()}>
              Roll back to last known good
            </Button>
          )}
          {status?.readyToInstall && bridgeReady && (
            <Button
              size="sm"
              variant="subtle"
              loading={busy}
              onClick={() => void handleScheduleInstall("on_close")}
            >
              {t("updates.app.actions.installOnClose", {
                defaultValue: "Install when I close Orrbit",
              })}
            </Button>
          )}
          <Button
            size="sm"
            variant="subtle"
            loading={busy}
            disabled={!bridgeReady}
            onClick={() => void handleRestart()}
          >
            {t("updates.app.actions.restart")}
          </Button>
          <Button
            size="sm"
            variant="subtle"
            disabled={!bridgeReady}
            onClick={() => setShowHistory((value) => !value)}
          >
            {t("updates.actions.history")}
          </Button>
        </div>
        {error && <p className="px-4 pb-4 text-sm text-danger">{error}</p>}
        {showHistory && bridgeReady && (
          <div className="border-t border-border px-4 py-4">
            <h3 className="text-sm font-medium text-content">{t("updates.app.historyTitle")}</h3>
            {history.length === 0 ? (
              <p className="mt-2 text-sm text-content-muted">{t("updates.historyEmpty")}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {history.map((entry) => (
                  <li
                    key={entry.id}
                    className="rounded-md border border-border bg-bg px-3 py-2 text-xs text-content-muted"
                  >
                    <span className="font-medium text-content">
                      {t(`updates.app.historyAction.${entry.action}`, {
                        defaultValue: entry.action,
                      })}
                    </span>
                    {entry.targetVersion && (
                      <>
                        <span className="mx-2">·</span>
                        {entry.previousVersion} → {entry.targetVersion}
                      </>
                    )}
                    <span className="mx-2">·</span>
                    {new Date(entry.at).toLocaleString(i18n.language)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </SettingsSection>

      <ConfirmDialog
        open={confirmOpen}
        title={t("updates.app.confirm.title")}
        description={t("updates.app.confirm.description", {
          current: displayedVersion,
          target: status?.latestVersion ?? "",
        })}
        confirmLabel={t("updates.confirm.install")}
        loading={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleInstall()}
      />

      <ConfirmDialog
        open={channelConfirm !== null}
        title={t("updates.app.channelConfirm.title", {
          defaultValue: "Leave the Stable channel?",
        })}
        description={t("updates.app.channelConfirm.description", {
          defaultValue:
            "Beta and Development builds may be less stable. Orrbit will check for updates on the new channel. An older version will never install without a separate confirmation.",
          channel: channelConfirm ?? "",
        })}
        confirmLabel={t("updates.app.channelConfirm.confirm", {
          defaultValue: "Change channel",
        })}
        loading={busy}
        onCancel={() => setChannelConfirm(null)}
        onConfirm={() => {
          const next = channelConfirm;
          setChannelConfirm(null);
          if (next) void applyChannel(next);
        }}
      />
    </>
  );
}

function InstanceUpdates() {
  const { t, i18n } = useTranslation();
  const [allowed, setAllowed] = useState(false);
  const [serviceAvailable, setServiceAvailable] = useState(false);
  const [instanceVersion, setInstanceVersion] = useState<string | null>(null);
  const [config, setConfig] = useState<UpdateConfigDTO | null>(null);
  const [availability, setAvailability] = useState<UpdateAvailabilityDTO | null>(null);
  const [operation, setOperation] = useState<UpdateProgressDTO | null>(null);
  const [history, setHistory] = useState<UpdateHistoryEntryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [hidden, setHidden] = useState(false);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const access = await api.getUpdateAccess();
      setAllowed(access.allowed);
      setServiceAvailable(access.serviceAvailable);

      if (!access.serviceAvailable) {
        setHidden(true);
        return;
      }
      setHidden(false);

      const versionRes = await api.getSystemVersion().catch(() => null);
      setInstanceVersion(versionRes?.version.version ?? null);

      if (!access.allowed) {
        setConfig(null);
        setAvailability(null);
        setOperation(null);
        setHistory([]);
        return;
      }

      const [configRes, availabilityRes, operationRes, historyRes] = await Promise.all([
        api.getUpdateConfig(),
        api.getUpdateAvailability().catch(() => null),
        api.getUpdateOperation(),
        api.getUpdateHistory(),
      ]);
      setConfig(configRes.config);
      if (availabilityRes) setAvailability(availabilityRes);
      setOperation(operationRes.operation);
      setHistory(historyRes.history);
    } catch (err) {
      if (err instanceof ApiError && err.status === 503) {
        setHidden(true);
      } else {
        setError(err instanceof Error ? err.message : t("updates.instance.errors.loadFailed"));
      }
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!allowed) return;
    const unsubscribe = socketManager.onUpdateProgress((progress) => {
      setOperation(progress);
      if (
        ["completed", "failed", "rollback_completed", "cancelled", "idle"].includes(progress.state)
      ) {
        void refresh();
      }
    });
    return unsubscribe;
  }, [allowed, refresh]);

  const allowsPolling = useAppActivityStore(selectAllowsNonessentialPolling);

  useEffect(() => {
    if (!allowed || !operation || !ACTIVE_STATES.has(operation.state) || !allowsPolling) return;
    const timer = window.setInterval(() => {
      void api
        .getUpdateOperation()
        .then((response) => setOperation(response.operation))
        .catch(() => undefined);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [allowed, allowsPolling, operation]);

  const canInstall = Boolean(
    allowed &&
      availability?.updateAvailable &&
      availability.latestVersion &&
      !ACTIVE_STATES.has(operation?.state ?? "idle"),
  );

  const stepLabel = useMemo(() => {
    if (!operation?.step) return operation?.message;
    return t(`updates.steps.${operation.step}`, {
      defaultValue: operation.stepLabel ?? operation.message ?? "",
    });
  }, [operation, t]);

  const handleCheck = async () => {
    setBusy(true);
    setError(null);
    try {
      setAvailability(await api.checkForUpdates(true));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("updates.errors.checkFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleInstall = async () => {
    if (!availability?.latestVersion) return;
    setConfirmOpen(false);
    setBusy(true);
    setError(null);
    try {
      const { operation: progress } = await api.installUpdate(
        availability.latestVersion,
        config?.channel,
      );
      setOperation(progress);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("updates.errors.installFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!operation?.operationId) return;
    setBusy(true);
    try {
      const { operation: progress } = await api.cancelUpdate(operation.operationId);
      setOperation(progress);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("updates.errors.cancelFailed"));
    } finally {
      setBusy(false);
    }
  };

  const handleChannelChange = async (channel: UpdateConfigDTO["channel"]) => {
    setBusy(true);
    try {
      const { config: next } = await api.updateReleaseChannel(channel);
      setConfig(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("updates.errors.configFailed"));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Spinner />
      </div>
    );
  }

  if (hidden || !serviceAvailable) return null;

  return (
    <>
      <SettingsSection
        title={t("updates.instance.title")}
        description={t("updates.instance.description")}
      >
        <SettingsRow label={t("updates.instance.currentVersion")}>
          <span className="text-sm text-content">{instanceVersion ?? "—"}</span>
        </SettingsRow>

        {!allowed ? (
          <p className="border-t border-border px-4 py-4 text-sm text-content-muted">
            {t("updates.instance.readOnly")}
          </p>
        ) : (
          <>
            {config && (
              <SelectRow
                label={t("updates.channel")}
                value={config.channel}
                options={UPDATE_CHANNELS.map((channel) => ({
                  value: channel,
                  label: t(`updates.channels.${channel}`),
                }))}
                onChange={(value) => void handleChannelChange(value as UpdateConfigDTO["channel"])}
                disabled={busy || ACTIVE_STATES.has(operation?.state ?? "idle")}
              />
            )}
            <SettingsRow label={t("updates.latestVersion")}>
              <span className="text-sm text-content">
                {availability?.latestVersion ?? t("updates.notCheckedYet")}
              </span>
            </SettingsRow>
            {availability?.lastCheckedAt && (
              <SettingsRow label={t("updates.lastChecked")}>
                <span className="text-sm text-content-muted">
                  {new Date(availability.lastCheckedAt).toLocaleString(i18n.language)}
                </span>
              </SettingsRow>
            )}
            {availability?.packageSizeBytes ? (
              <SettingsRow label={t("updates.packageSize")}>
                <span className="text-sm text-content-muted">
                  {formatBytes(availability.packageSizeBytes)}
                </span>
              </SettingsRow>
            ) : null}
            <div className="flex flex-wrap gap-2 border-t border-border px-4 py-4">
              <Button size="sm" loading={busy} onClick={() => void handleCheck()}>
                {t("updates.actions.check")}
              </Button>
              {canInstall && (
                <Button size="sm" variant="primary" onClick={() => setConfirmOpen(true)}>
                  {t("updates.actions.install")}
                </Button>
              )}
              {operation?.canCancel && (
                <Button size="sm" variant="subtle" onClick={() => void handleCancel()}>
                  {t("updates.actions.cancel")}
                </Button>
              )}
              <Button size="sm" variant="subtle" onClick={() => setShowHistory((value) => !value)}>
                {t("updates.actions.history")}
              </Button>
            </div>
            {availability?.releaseNotes && (
              <div className="border-t border-border px-4 py-4">
                <h3 className="text-sm font-medium text-content">{t("updates.releaseNotes")}</h3>
                <pre className="mt-2 whitespace-pre-wrap rounded-md border border-border bg-bg px-3 py-3 text-xs text-content-muted">
                  {availability.releaseNotes}
                </pre>
              </div>
            )}
            {operation && operation.state !== "idle" && (
              <div className="border-t border-border px-4 py-4">
                <h3 className="text-sm font-medium text-content">{t("updates.progressTitle")}</h3>
                <p className="mt-1 text-sm text-content">{stepLabel}</p>
                {operation.downloadTotalBytes && operation.downloadCompletedBytes !== null ? (
                  <div className="mt-3">
                    <div className="h-2 overflow-hidden rounded-full bg-bg-raised">
                      <div
                        className="h-full bg-brand transition-all"
                        style={{ width: `${operation.downloadPercent ?? 0}%` }}
                      />
                    </div>
                    <p className="mt-1 text-xs text-content-muted">
                      {formatBytes(operation.downloadCompletedBytes)} /{" "}
                      {formatBytes(operation.downloadTotalBytes)}
                    </p>
                  </div>
                ) : ACTIVE_STATES.has(operation.state) ? (
                  <div className="mt-3 flex items-center gap-2 text-xs text-content-muted">
                    <Spinner className="h-4 w-4" />
                    {t("updates.working")}
                  </div>
                ) : null}
                {operation.state === "completed" && (
                  <p className="mt-2 text-sm text-success">{t("updates.completed")}</p>
                )}
                {operation.state === "failed" && (
                  <p className="mt-2 text-sm text-danger">{t("updates.failed")}</p>
                )}
                {operation.state === "rollback_completed" && (
                  <p className="mt-2 text-sm text-content-muted">
                    {t("updates.rollbackCompleted")}
                  </p>
                )}
              </div>
            )}
            {error && <p className="px-4 pb-4 text-sm text-danger">{error}</p>}
            {showHistory && (
              <div className="border-t border-border px-4 py-4">
                <h3 className="text-sm font-medium text-content">
                  {t("updates.instance.historyTitle")}
                </h3>
                {history.length === 0 ? (
                  <p className="mt-2 text-sm text-content-muted">{t("updates.historyEmpty")}</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {history.map((entry) => (
                      <li
                        key={entry.id}
                        className="rounded-md border border-border bg-bg px-3 py-2 text-xs text-content-muted"
                      >
                        <span className="font-medium text-content">
                          {entry.previousVersion} → {entry.targetVersion}
                        </span>
                        <span className="mx-2">·</span>
                        {t(`updates.status.${entry.status}`, { defaultValue: entry.status })}
                        <span className="mx-2">·</span>
                        {new Date(entry.startedAt).toLocaleString(i18n.language)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
      </SettingsSection>

      <ConfirmDialog
        open={confirmOpen}
        title={t("updates.confirm.title")}
        description={t("updates.confirm.description", {
          current: instanceVersion ?? "",
          target: availability?.latestVersion ?? "",
          size: formatBytes(availability?.packageSizeBytes),
        })}
        confirmLabel={t("updates.confirm.install")}
        loading={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleInstall()}
      />
    </>
  );
}

export function ApplicationUpdatesSection() {
  return (
    <div className="space-y-6">
      <DesktopApplicationUpdates />
      <InstanceUpdates />
    </div>
  );
}
