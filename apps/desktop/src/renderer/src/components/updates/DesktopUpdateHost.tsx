import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import type {
  DesktopInstallBehavior,
  DesktopUpdateStatus,
} from "../../../../preload/bridge-types.js";
import { cn } from "../../lib/cn.js";
import { outbox } from "../../lib/outbox.js";
import { getTransferActivity } from "../../lib/transfer-scheduler.js";
import { useAppActivityStore } from "../../store/app-activity.js";
import { useUiStore } from "../../store/ui.js";
import { Button } from "../ui/Button.js";
import { Icon } from "../ui/Icons.js";
import {
  type DesktopUpdatePresentation,
  INSTALL_BEHAVIOR_TRANSLATION_KEYS,
  resolveDesktopUpdatePresentation,
} from "./desktop-update-presentation.js";

interface DesktopUpdateContextValue {
  status: DesktopUpdateStatus | null;
  presentation: DesktopUpdatePresentation | null;
  busy: boolean;
  download: () => Promise<void>;
  relaunch: () => Promise<void>;
  scheduleInstall: (mode: DesktopInstallBehavior) => Promise<void>;
  snooze: () => Promise<void>;
}

const DesktopUpdateContext = createContext<DesktopUpdateContextValue | null>(null);

/** Owns the renderer's single application-level update presentation state. */
export function DesktopUpdateHost({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<DesktopUpdateStatus | null>(null);
  const [eventVersion, setEventVersion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    const updates = window.orrbit.updates;
    if (!updates) return;

    const connection =
      typeof navigator !== "undefined"
        ? (
            navigator as Navigator & {
              connection?: {
                saveData?: boolean;
                type?: string;
                addEventListener?: (type: string, listener: () => void) => void;
                removeEventListener?: (type: string, listener: () => void) => void;
              };
            }
          ).connection
        : undefined;

    const pushNetwork = () => {
      const metered = Boolean(
        connection?.saveData || connection?.type === "cellular" || connection?.type === "bluetooth",
      );
      void updates.setNetwork?.({ metered });
    };
    const pushContext = () => {
      const policy = useAppActivityStore.getState().policy;
      const transfer = getTransferActivity();
      void updates.setNetwork?.({ metered: policy.limitedNetwork });
      void updates.setContext?.({
        transferring: transfer.active > 0 || outbox.getMetrics().sending > 0,
        criticalOperation: policy.offline || policy.safeMode,
      });
    };

    const refreshStatus = () => {
      void updates
        .getStatus()
        .then(setStatus)
        .catch(() => undefined);
    };

    refreshStatus();
    pushNetwork();
    pushContext();
    connection?.addEventListener?.("change", pushNetwork);
    const unsubscribePolicy = useAppActivityStore.subscribe(pushContext);
    window.addEventListener("orrbit:transfer-activity", pushContext);

    const unsubProgress = updates.onProgress?.(setStatus);
    const unsubEvent = updates.onEvent?.((event) => {
      if (event.type === "update-ready" || event.type === "update-available") {
        setEventVersion(event.version);
        refreshStatus();
      } else if (event.type === "prepare-install") {
        window.dispatchEvent(new Event("orrbit:flush-drafts"));
        void outbox.flush();
      }
    });

    return () => {
      unsubProgress?.();
      unsubEvent?.();
      connection?.removeEventListener?.("change", pushNetwork);
      unsubscribePolicy();
      window.removeEventListener("orrbit:transfer-activity", pushContext);
    };
  }, []);

  const runStatusAction = useCallback(
    async (action: () => Promise<DesktopUpdateStatus | { ok: boolean }>) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      try {
        const next = await action();
        if ("currentVersion" in next) setStatus(next);
      } catch {
        const updates = window.orrbit.updates;
        if (updates) {
          try {
            setStatus(await updates.getStatus());
          } catch {
            // The detailed bridge error remains available in Settings → Updates.
          }
        }
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [],
  );

  const value = useMemo<DesktopUpdateContextValue>(() => {
    const updates = window.orrbit.updates;
    return {
      status,
      presentation: resolveDesktopUpdatePresentation(status, eventVersion),
      busy,
      download: async () => {
        if (updates) await runStatusAction(() => updates.download());
      },
      relaunch: async () => {
        if (updates) await runStatusAction(() => updates.relaunch());
      },
      scheduleInstall: async (mode) => {
        if (updates) await runStatusAction(() => updates.scheduleInstall(mode));
      },
      snooze: async () => {
        if (updates) await runStatusAction(() => updates.snooze());
      },
    };
  }, [busy, eventVersion, runStatusAction, status]);

  return <DesktopUpdateContext.Provider value={value}>{children}</DesktopUpdateContext.Provider>;
}

function versionBadge(version: string | null): string | null {
  if (!version) return null;
  return version.startsWith("v") ? version : `v${version}`;
}

export function DesktopUpdateIndicator() {
  const update = useContext(DesktopUpdateContext);
  const { t } = useTranslation();
  const openSettings = useUiStore((state) => state.openSettings);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const presentation = update?.presentation ?? null;

  useEffect(() => {
    if (!open) return;
    const close = (returnFocus: boolean) => {
      setOpen(false);
      if (returnFocus) window.setTimeout(() => buttonRef.current?.focus(), 0);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(true);
    };
    const onMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [open]);

  if (!update || !presentation) return null;

  const { kind, percent, version } = presentation;
  const badge = versionBadge(version);
  const verifying = update.status?.downloadPhase === "verifying";
  const titleKey = `updates.app.indicator.${kind}Title`;
  const ariaKey = `updates.app.indicator.${kind}Aria`;
  const statusKey = verifying
    ? "updates.app.indicator.verifyingStatus"
    : `updates.app.indicator.${kind}Status`;
  const label = t(ariaKey, {
    version: badge ?? t("updates.app.indicator.unknownVersion"),
    percent: Math.round(percent ?? 0),
  });
  const closePanel = () => setOpen(false);
  const openUpdateSettings = () => {
    closePanel();
    openSettings("management.updates");
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        key={`${kind}:${version ?? "unknown"}`}
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls="desktop-update-panel"
        title={label}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "desktop-update-indicator-enter app-no-drag relative flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
          kind === "ready"
            ? "bg-success/10 text-success hover:bg-success/15"
            : kind === "failed"
              ? "bg-danger/10 text-danger hover:bg-danger/15"
              : "text-content-muted hover:bg-bg-hover hover:text-content",
        )}
      >
        <Icon name={kind === "failed" ? "activity" : "download"} size={16} />
        {kind === "ready" && (
          <span className="hidden whitespace-nowrap sm:inline">
            {t("updates.app.indicator.readyLabel")}
          </span>
        )}
        {kind === "downloading" && percent !== null && (
          <span className="tabular-nums">{Math.round(percent)}%</span>
        )}
        <span
          className={cn(
            "absolute right-1 top-1 h-1.5 w-1.5 rounded-full",
            kind === "ready" ? "bg-success" : kind === "failed" ? "bg-danger" : "bg-brand",
          )}
        />
        {kind === "downloading" && percent !== null && (
          <span className="absolute inset-x-1 bottom-0 h-0.5 overflow-hidden rounded-full bg-border">
            <span
              className="block h-full bg-brand transition-[width]"
              style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
            />
          </span>
        )}
      </button>

      {open && (
        <section
          id="desktop-update-panel"
          role="dialog"
          aria-labelledby="desktop-update-title"
          className="absolute right-0 top-full z-[70] mt-2 flex max-h-[min(34rem,calc(100vh-5rem))] w-[min(24rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border border-border bg-bg-panel shadow-xl"
        >
          <div className="flex items-start gap-3 border-b border-border px-4 py-3.5">
            <span
              className={cn(
                "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                kind === "ready"
                  ? "bg-success/10 text-success"
                  : kind === "failed"
                    ? "bg-danger/10 text-danger"
                    : "bg-brand/10 text-brand",
              )}
            >
              <Icon name={kind === "failed" ? "activity" : "download"} size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="desktop-update-title" className="text-sm font-semibold text-content">
                  {t(titleKey)}
                </h2>
                {badge && (
                  <span className="rounded-full border border-border bg-bg-raised px-2 py-0.5 text-[11px] font-medium text-content-muted">
                    {badge}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs leading-5 text-content-muted">
                {t(statusKey, {
                  version: badge ?? t("updates.app.indicator.unknownVersion"),
                  percent: Math.round(percent ?? 0),
                })}
              </p>
            </div>
            <button
              type="button"
              aria-label={t("common.close")}
              onClick={closePanel}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-content-muted hover:bg-bg-hover hover:text-content focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
            >
              <Icon name="close" size={15} />
            </button>
          </div>

          <div className="min-h-0 overflow-y-auto px-4 py-3.5">
            {kind === "downloading" && (
              <div className="mb-3" aria-label={t("updates.app.indicator.downloadProgress")}>
                <div className="h-1.5 overflow-hidden rounded-full bg-bg-raised">
                  <div
                    className="h-full bg-brand transition-[width]"
                    style={{ width: `${Math.max(0, Math.min(100, percent ?? 0))}%` }}
                  />
                </div>
                <p className="mt-1.5 text-xs tabular-nums text-content-faint">
                  {t("updates.app.indicator.downloadedPercent", {
                    percent: Math.round(percent ?? 0),
                  })}
                </p>
              </div>
            )}

            <h3 className="text-xs font-medium text-content-muted">
              {t("updates.app.indicator.releaseNotesPreview")}
            </h3>
            <p className="mt-1.5 max-h-24 overflow-y-auto whitespace-pre-wrap text-sm leading-5 text-content">
              {update.status?.releaseNotes || t("updates.app.indicator.noReleaseNotes")}
            </p>

            {update.status?.pendingInstallMode && (
              <p className="mt-3 border-t border-border pt-3 text-xs text-content-muted">
                {t("updates.app.indicator.scheduledMode", {
                  mode: t(INSTALL_BEHAVIOR_TRANSLATION_KEYS[update.status.pendingInstallMode]),
                })}
              </p>
            )}
          </div>

          <div className="border-t border-border p-3">
            {kind === "ready" ? (
              <div className="space-y-2">
                <Button
                  size="sm"
                  className="w-full"
                  loading={update.busy}
                  onClick={() => void update.relaunch()}
                >
                  {t("updates.app.banner.restartUpdate")}
                </Button>
                <Button
                  size="sm"
                  variant="subtle"
                  className="w-full"
                  loading={update.busy}
                  onClick={() => void update.scheduleInstall("on_close")}
                >
                  {t("updates.app.banner.installOnClose")}
                </Button>
              </div>
            ) : kind === "available" || kind === "failed" ? (
              <Button
                size="sm"
                className="w-full"
                loading={update.busy}
                onClick={() => void update.download()}
              >
                {kind === "failed"
                  ? t("updates.app.actions.retryDownload")
                  : t("updates.app.actions.download")}
              </Button>
            ) : null}

            <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
              <Button size="sm" variant="ghost" onClick={openUpdateSettings}>
                {t("updates.releaseNotes")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                loading={update.busy}
                onClick={() => void update.snooze()}
              >
                {t("updates.app.banner.later")}
              </Button>
            </div>
          </div>
        </section>
      )}

      <span className="sr-only" aria-live="polite">
        {kind === "ready" ? label : ""}
      </span>
    </div>
  );
}
