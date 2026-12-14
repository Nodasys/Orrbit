import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { useConnectionStore } from "../../store/connection.js";
import { Button } from "../ui/Button.js";
import { Icon, type IconName } from "../ui/Icons.js";

const SHOW_DELAY_MS = 700;

/**
 * Compact connection notice. Healthy connections stay quiet.
 * Synchronizing while connected does not show reconnect chrome.
 * Icons are SVG-only — never emoji.
 */
export function ConnectionBanner() {
  const { t } = useTranslation();
  const phase = useConnectionStore((state) => state.phase);
  const syncInFlight = useConnectionStore((state) => state.syncInFlight);
  const previousPhase = useRef(phase);
  const [showRestored, setShowRestored] = useState(false);
  const [visible, setVisible] = useState(false);
  const manualRecoveryInFlight = useConnectionStore((state) => state.manualRecoveryInFlight);
  const retryNow = useConnectionStore((state) => state.retryNow);

  const problemPhase =
    phase !== "connected" &&
    phase !== "initializing" &&
    phase !== "synchronizing" &&
    !(phase === "authenticating" && syncInFlight);

  useEffect(() => {
    const wasProblem =
      previousPhase.current !== "connected" && previousPhase.current !== "initializing";
    if (wasProblem && phase === "connected") {
      setShowRestored(true);
      setVisible(false);
      const timer = window.setTimeout(() => setShowRestored(false), 2_200);
      previousPhase.current = phase;
      return () => window.clearTimeout(timer);
    }
    previousPhase.current = phase;
    return undefined;
  }, [phase]);

  useEffect(() => {
    if (!problemPhase) {
      setVisible(false);
      return;
    }
    // Offline / failed are actionable immediately; transient reconnect gets a short grace.
    if (phase === "offline" || phase === "failed") {
      setVisible(true);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), SHOW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [problemPhase, phase]);

  if (showRestored) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="app-no-drag pointer-events-none absolute left-1/2 top-3 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full border border-success/30 bg-bg-panel/95 px-3 py-1.5 text-xs text-content shadow-lg backdrop-blur"
      >
        <Icon name="check" size={14} className="text-success" />
        <span className="font-medium">{t("connection.restored")}</span>
      </div>
    );
  }

  if (!visible || !problemPhase) return null;

  const iconName: IconName =
    phase === "offline"
      ? "wifiOff"
      : phase === "failed"
        ? "alert"
        : phase === "degraded"
          ? "wifi"
          : "refresh";

  const title =
    phase === "offline"
      ? t("connection.offlineTitle")
      : phase === "failed"
        ? t("connection.failedTitle")
        : phase === "degraded"
          ? t("connection.degradedTitle")
          : phase === "authenticating"
            ? t("connection.authenticating")
            : t("connection.reconnectingTitle");

  const detail =
    phase === "offline"
      ? t("connection.offlineDetail")
      : phase === "failed"
        ? t("connection.failedDetail")
        : phase === "degraded"
          ? t("connection.degradedDetail")
          : phase === "reconnecting" || phase === "disconnected"
            ? t("connection.reconnectingDetail")
            : null;

  const showRetry =
    phase === "reconnecting" ||
    phase === "failed" ||
    phase === "disconnected" ||
    phase === "degraded" ||
    phase === "offline";

  const urgent = phase === "offline" || phase === "failed";
  const retryLabel = manualRecoveryInFlight ? t("connection.retrying") : t("connection.retryNow");

  return (
    <div
      role={urgent ? "alert" : "status"}
      aria-live={urgent ? "assertive" : "polite"}
      className={cn(
        "app-no-drag absolute left-1/2 top-3 z-[60] flex w-max max-w-[min(34rem,calc(100%-2rem))] -translate-x-1/2 animate-slide-down items-center gap-3 rounded-xl border px-3 py-2 text-xs shadow-xl backdrop-blur",
        urgent
          ? "border-danger/30 bg-bg-panel/95 text-danger-fg"
          : "border-border bg-bg-panel/95 text-content",
      )}
    >
      <Icon
        name={iconName}
        size={15}
        className={cn(urgent ? "text-danger" : "text-brand", !urgent && "animate-spin")}
      />
      <div className="min-w-0 flex-1">
        <p className="font-medium leading-snug">{title}</p>
        {detail ? <p className="mt-0.5 text-[11px] text-content-muted">{detail}</p> : null}
      </div>
      {showRetry && (
        <Button
          size="sm"
          className="shrink-0 whitespace-nowrap"
          variant={urgent ? "subtle" : "ghost"}
          disabled={manualRecoveryInFlight}
          onClick={() => void retryNow()}
          aria-label={retryLabel}
        >
          {retryLabel}
        </Button>
      )}
    </div>
  );
}
