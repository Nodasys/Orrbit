import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { useConnectionStore } from "../../store/connection.js";
import { Button } from "../ui/Button.js";
import { Icon } from "../ui/Icons.js";

/**
 * Compact connection notice. Shows phase-based normal language only —
 * never appends raw transport / HTTP / exception strings.
 */
export function ConnectionBanner() {
  const { t } = useTranslation();
  const phase = useConnectionStore((state) => state.phase);
  const previousPhase = useRef(phase);
  const [showRestored, setShowRestored] = useState(false);
  const manualRecoveryInFlight = useConnectionStore((state) => state.manualRecoveryInFlight);
  const retryNow = useConnectionStore((state) => state.retryNow);

  useEffect(() => {
    const wasProblem =
      previousPhase.current !== "connected" && previousPhase.current !== "initializing";
    if (wasProblem && phase === "connected") {
      setShowRestored(true);
      const timer = window.setTimeout(() => setShowRestored(false), 2_500);
      previousPhase.current = phase;
      return () => window.clearTimeout(timer);
    }
    previousPhase.current = phase;
    return undefined;
  }, [phase]);

  if (showRestored) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="app-no-drag flex shrink-0 items-center gap-2 border-b border-success/25 bg-success/10 px-4 py-2 text-xs text-content"
      >
        <Icon name="spark" size={14} className="text-success" />
        <span className="font-medium">{t("connection.restored")}</span>
      </div>
    );
  }

  if (phase === "connected" || phase === "initializing") return null;

  const title =
    phase === "offline"
      ? t("connection.offlineTitle")
      : phase === "synchronizing"
        ? t("connection.synchronizing")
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
        "app-no-drag flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2.5 text-xs",
        urgent
          ? "border-danger/25 bg-danger-muted/80 text-danger-fg"
          : "border-border/80 bg-bg-raised/90 text-content shadow-sm",
      )}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <span
          className={cn(
            "mt-0.5 h-2 w-2 shrink-0 rounded-full",
            urgent ? "bg-danger" : "bg-brand animate-pulse",
          )}
          aria-hidden
        />
        <div className="min-w-0">
          <p className="font-medium leading-snug">{title}</p>
          {detail ? <p className="mt-0.5 text-[11px] opacity-80">{detail}</p> : null}
        </div>
      </div>
      {showRetry && (
        <Button
          size="sm"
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
