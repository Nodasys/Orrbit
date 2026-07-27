import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useUiStore } from "../../store/ui.js";
import { Button } from "../ui/Button.js";
import { outbox } from "../../lib/outbox.js";
import { useAppActivityStore } from "../../store/app-activity.js";
import { getTransferActivity } from "../../lib/transfer-scheduler.js";

/**
 * Non-blocking banner for desktop update-ready / available events.
 * Mount once at app root. Persists “Later” via main-process snooze.
 */
export function DesktopUpdateHost() {
  const { t } = useTranslation();
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);
  const openSettings = useUiStore((s) => s.openSettings);
  const [banner, setBanner] = useState<{
    kind: "available" | "ready";
    version: string;
  } | null>(null);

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
        connection?.saveData ||
          connection?.type === "cellular" ||
          connection?.type === "bluetooth",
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
    pushNetwork();
    pushContext();
    connection?.addEventListener?.("change", pushNetwork);
    const unsubscribePolicy = useAppActivityStore.subscribe(pushContext);
    window.addEventListener("orrbit:transfer-activity", pushContext);

    const unsubProgress = updates.onProgress?.(() => undefined);
    const unsubEvent = updates.onEvent?.((event) => {
      if (event.type === "update-ready") {
        setBanner({ kind: "ready", version: event.version });
      } else if (event.type === "update-available") {
        setBanner({ kind: "available", version: event.version });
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

  if (!banner) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[90] flex justify-center px-4">
      <div className="pointer-events-auto flex max-w-xl flex-wrap items-center gap-2 rounded-lg border border-border bg-bg-panel px-3 py-2 shadow-xl">
        <p className="min-w-0 flex-1 text-sm text-content">
          {banner.kind === "ready"
            ? t("updates.app.banner.ready", {
                version: banner.version,
                defaultValue: "An Orrbit update is ready ({{version}}).",
              })
            : t("updates.app.banner.available", {
                version: banner.version,
                defaultValue: "Orrbit {{version}} is available.",
              })}
        </p>
        {banner.kind === "ready" ? (
          <>
            <Button
              size="sm"
              onClick={() => {
                void window.orrbit.updates?.relaunch();
              }}
            >
              {t("updates.app.banner.restartUpdate", { defaultValue: "Restart and update" })}
            </Button>
            <Button
              size="sm"
              variant="subtle"
              onClick={() => {
                void window.orrbit.updates?.scheduleInstall("on_close").then(() => setBanner(null));
              }}
            >
              {t("updates.app.banner.installOnClose", {
                defaultValue: "Install when I close Orrbit",
              })}
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            onClick={() => {
              void window.orrbit.updates?.download().then(() => setBanner(null));
            }}
          >
            {t("updates.app.actions.download", { defaultValue: "Download" })}
          </Button>
        )}
        <Button
          size="sm"
          variant="subtle"
          onClick={() => {
            openSettings();
            setSettingsSection("management.updates");
            setBanner(null);
          }}
        >
          {t("updates.releaseNotes")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            void window.orrbit.updates?.snooze().then(() => setBanner(null));
          }}
        >
          {t("updates.app.banner.later", { defaultValue: "Later" })}
        </Button>
      </div>
    </div>
  );
}
