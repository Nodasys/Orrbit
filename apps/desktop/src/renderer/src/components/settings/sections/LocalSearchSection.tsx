import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { LocalCoreStatus } from "../../../../../preload/bridge-types.js";
import { getUserFacingErrorMessage } from "../../../lib/user-facing-error.js";
import { useSettingsStore } from "../../../store/settings.js";
import { useToastStore } from "../../../store/toast.js";
import { Button } from "../../ui/Button.js";
import { Icon } from "../../ui/Icons.js";
import { SettingsRow, SettingsSection, ToggleRow, UnavailableBanner } from "../SettingsControls.js";

function useLocalCoreStatus(): LocalCoreStatus | null {
  const [status, setStatus] = useState<LocalCoreStatus | null>(null);
  useEffect(() => {
    const bridge = window.orrbit?.localCore;
    if (!bridge) return;
    let alive = true;
    // Counts are refreshed when the page opens, then follow every change.
    void bridge
      .refresh()
      .then((value) => alive && setStatus(value))
      .catch(() => undefined);
    const unsubscribe = bridge.subscribe((value) => alive && setStatus(value));
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);
  return status;
}

function formatBytes(bytes: number, language: string): string {
  const units = ["B", "KB", "MB", "GB"] as const;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${new Intl.NumberFormat(language, { maximumFractionDigits: unit === 0 ? 0 : 1 }).format(value)} ${units[unit]}`;
}

/** Settings → Local search: the Rust core's encrypted index on this computer. */
export function LocalSearchSection() {
  const { t, i18n } = useTranslation();
  const status = useLocalCoreStatus();
  const machine = useSettingsStore((s) => s.machine);
  const updateMachine = useSettingsStore((s) => s.updateMachine);
  const pushToast = useToastStore((s) => s.push);
  const [busy, setBusy] = useState(false);
  const bridge = window.orrbit?.localCore;

  if (!bridge || (status && !status.available)) {
    return (
      <SettingsSection title={t("localSearch.title")}>
        <UnavailableBanner
          title={t("localSearch.unavailableTitle")}
          reason={t("localSearch.unavailableReason")}
        />
      </SettingsSection>
    );
  }
  if (!status || !machine) return null;
  const enabled = machine.localSearchEnabled !== false;
  const number = new Intl.NumberFormat(i18n.language);

  const clear = async () => {
    setBusy(true);
    try {
      await bridge.clear();
      pushToast(t("localSearch.cleared"), "success");
    } catch (error) {
      pushToast(getUserFacingErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SettingsSection title={t("localSearch.title")} description={t("localSearch.description")}>
        <ToggleRow
          label={t("localSearch.enable")}
          description={t("localSearch.enableHint")}
          checked={enabled}
          onChange={(localSearchEnabled) => void updateMachine({ localSearchEnabled })}
        />
        {enabled && (
          <>
            <SettingsRow
              label={t("localSearch.indexed")}
              description={t("localSearch.indexedHint", {
                conversations: number.format(status.conversations),
              })}
            >
              <span className="text-sm tabular-nums text-content-muted">
                {t("localSearch.messages", {
                  count: status.messages,
                  formatted: number.format(status.messages),
                })}
              </span>
            </SettingsRow>
            <SettingsRow label={t("localSearch.size")} description={t("localSearch.sizeHint")}>
              <span className="text-sm tabular-nums text-content-muted">
                {formatBytes(status.bytes, i18n.language)}
              </span>
            </SettingsRow>
            <SettingsRow label={t("localSearch.clear")} description={t("localSearch.clearHint")}>
              <Button
                variant="subtle"
                size="sm"
                disabled={busy || status.messages === 0}
                onClick={() => void clear()}
              >
                {t("localSearch.clearAction")}
              </Button>
            </SettingsRow>
          </>
        )}
      </SettingsSection>

      <SettingsSection title={t("localSearch.howTitle")}>
        <ul className="settings-block grid gap-2 text-[13px] leading-5 text-content-muted">
          {(["speed", "offline", "encrypted", "private"] as const).map((key) => (
            <li key={key} className="flex gap-2">
              <Icon
                name={
                  key === "speed"
                    ? "spark"
                    : key === "offline"
                      ? "wifiOff"
                      : key === "encrypted"
                        ? "lock"
                        : "eyeOff"
                }
                className="mt-0.5 h-4 w-4 shrink-0 text-content-faint"
              />
              <span>{t(`localSearch.how.${key}`)}</span>
            </li>
          ))}
        </ul>
      </SettingsSection>
    </>
  );
}
