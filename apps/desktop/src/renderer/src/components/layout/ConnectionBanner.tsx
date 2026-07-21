import { useTranslation } from "react-i18next";
import { useConnectionStore } from "../../store/connection.js";
import { Button } from "../ui/Button.js";
import { cn } from "../../lib/cn.js";

export function ConnectionBanner() {
  const { t } = useTranslation();
  const phase = useConnectionStore((state) => state.phase);
  const manualRecoveryInFlight = useConnectionStore((state) => state.manualRecoveryInFlight);
  const retryNow = useConnectionStore((state) => state.retryNow);

  if (phase === "connected" || phase === "initializing") return null;

  const label =
    phase === "offline"
      ? t("connection.offline")
      : phase === "synchronizing"
        ? t("connection.synchronizing")
        : phase === "failed"
          ? t("connection.failed")
          : phase === "degraded"
            ? t("connection.degraded")
            : phase === "authenticating"
              ? t("connection.authenticating")
              : t("connection.reconnecting");

  const showRetry =
    phase === "reconnecting" ||
    phase === "failed" ||
    phase === "disconnected" ||
    phase === "degraded" ||
    phase === "offline";

  const retryLabel = manualRecoveryInFlight ? t("connection.retrying") : t("connection.retryNow");

  return (
    <div
      className={cn(
        "app-no-drag flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2 text-xs",
        phase === "offline" || phase === "failed"
          ? "border-danger/30 bg-danger-muted text-danger-fg"
          : "border-brand/30 bg-brand-muted/60 text-content",
      )}
    >
      <span>{label}</span>
      {showRetry && (
        <Button
          size="sm"
          variant="ghost"
          disabled={manualRecoveryInFlight}
          onClick={() => void retryNow()}
        >
          {retryLabel}
        </Button>
      )}
    </div>
  );
}
