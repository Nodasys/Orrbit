import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  UpdateAvailabilityDTO,
  UpdateConfigDTO,
  UpdateHistoryEntryDTO,
  UpdateProgressDTO,
} from "@orrbit/shared";
import { UPDATE_CHANNELS } from "@orrbit/shared";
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

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes) return "—";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ApplicationUpdatesSection() {
  const { t, i18n } = useTranslation();
  const [config, setConfig] = useState<UpdateConfigDTO | null>(null);
  const [availability, setAvailability] = useState<UpdateAvailabilityDTO | null>(null);
  const [operation, setOperation] = useState<UpdateProgressDTO | null>(null);
  const [history, setHistory] = useState<UpdateHistoryEntryDTO[]>([]);
  const [installedVersion, setInstalledVersion] = useState<string>("—");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const [versionRes, configRes, availabilityRes, operationRes, historyRes] =
        await Promise.all([
          api.getSystemVersion(),
          api.getUpdateConfig(),
          api.getUpdateAvailability().catch(() => null),
          api.getUpdateOperation(),
          api.getUpdateHistory(),
        ]);
      setInstalledVersion(versionRes.version.version);
      setConfig(configRes.config);
      if (availabilityRes) setAvailability(availabilityRes);
      setOperation(operationRes.operation);
      setHistory(historyRes.history);
      setUnavailable(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 503) {
        setUnavailable(true);
      } else if (err instanceof ApiError && err.status === 403) {
        setError(t("updates.errors.forbidden"));
      } else {
        setError(err instanceof Error ? err.message : t("updates.errors.loadFailed"));
      }
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const unsubscribe = socketManager.onUpdateProgress((progress) => {
      setOperation(progress);
      if (["completed", "failed", "rollback_completed", "cancelled", "idle"].includes(progress.state)) {
        void refresh();
      }
    });
    return unsubscribe;
  }, [refresh]);

  const allowsPolling = useAppActivityStore(selectAllowsNonessentialPolling);

  useEffect(() => {
    if (!operation || !ACTIVE_STATES.has(operation.state) || !allowsPolling) return;
    const timer = window.setInterval(() => {
      void api
        .getUpdateOperation()
        .then((response) => setOperation(response.operation))
        .catch(() => undefined);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [allowsPolling, operation]);

  const canInstall = Boolean(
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
      const result = await api.checkForUpdates(true);
      setAvailability(result);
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
      <div className="flex justify-center py-10">
        <Spinner />
      </div>
    );
  }

  if (unavailable) {
    return (
      <SettingsSection
        title={t("updates.title")}
        description={t("updates.description")}
      >
        <p className="px-4 py-4 text-sm text-content-muted">{t("updates.unavailable")}</p>
      </SettingsSection>
    );
  }

  return (
    <>
      <SettingsSection
        title={t("updates.title")}
        description={t("updates.description")}
      >
        <SettingsRow label={t("updates.currentVersion")}>
          <span className="text-sm text-content">{installedVersion}</span>
        </SettingsRow>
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
              <p className="mt-2 text-sm text-content-muted">{t("updates.rollbackCompleted")}</p>
            )}
          </div>
        )}
        {error && <p className="px-4 pb-4 text-sm text-danger">{error}</p>}
        {showHistory && (
          <div className="border-t border-border px-4 py-4">
            <h3 className="text-sm font-medium text-content">{t("updates.historyTitle")}</h3>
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
      </SettingsSection>

      <ConfirmDialog
        open={confirmOpen}
        title={t("updates.confirm.title")}
        description={t("updates.confirm.description", {
          current: installedVersion,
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
