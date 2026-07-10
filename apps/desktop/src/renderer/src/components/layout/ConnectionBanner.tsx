import { useTranslation } from "react-i18next";
import { useConnectionStore } from "../../store/connection.js";
import { Button } from "../ui/Button.js";
import { cn } from "../../lib/cn.js";

export function ConnectionBanner() {
  const { t } = useTranslation();
  const status = useConnectionStore((state) => state.status);
  const retryNow = useConnectionStore((state) => state.retryNow);

  if (status === "connected") return null;

  const label =
    status === "offline"
      ? t("connection.offline")
      : status === "reconnecting"
        ? t("connection.reconnecting")
        : t("connection.degraded");

  return (
    <div
      className={cn(
        "app-no-drag flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2 text-xs",
        status === "offline"
          ? "border-danger/30 bg-[#241419] text-red-100"
          : "border-brand/30 bg-brand/10 text-content",
      )}
    >
      <span>{label}</span>
      <Button size="sm" variant="ghost" onClick={() => retryNow()}>
        {t("connection.retryNow")}
      </Button>
    </div>
  );
}
