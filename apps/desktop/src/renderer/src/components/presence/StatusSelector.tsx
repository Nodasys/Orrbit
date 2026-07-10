import { useTranslation } from "react-i18next";
import type { UserPresenceStatus } from "@orrbit/shared";
import { cn } from "../../lib/cn.js";
import { PresenceDot } from "./PresenceDot.js";

const selectableStatuses: { value: UserPresenceStatus; labelKey: string; dot: keyof typeof statusToDisplay }[] = [
  { value: "online", labelKey: "presence.online", dot: "online" },
  { value: "idle", labelKey: "presence.away", dot: "away" },
  { value: "do_not_disturb", labelKey: "presence.do_not_disturb", dot: "do_not_disturb" },
  { value: "invisible", labelKey: "presence.invisible", dot: "offline" },
];

const statusToDisplay = {
  online: "online",
  idle: "away",
  do_not_disturb: "do_not_disturb",
  invisible: "offline",
} as const;

interface StatusSelectorProps {
  value: UserPresenceStatus;
  onChange: (status: UserPresenceStatus) => void;
  className?: string;
}

export function StatusSelector({ value, onChange, className }: StatusSelectorProps) {
  const { t } = useTranslation();

  return (
    <div className={cn("space-y-0.5", className)} role="menu" aria-label={t("presence.setStatus")}>
      {selectableStatuses.map((item) => (
        <button
          key={item.value}
          type="button"
          role="menuitemradio"
          aria-checked={value === item.value}
          onClick={() => onChange(item.value)}
          className={cn(
            "flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-content-muted hover:bg-bg-hover hover:text-content",
            value === item.value && "text-content",
          )}
        >
          <PresenceDot status={statusToDisplay[item.dot]} size={8} borderClassName="border-bg-panel" />
          {t(item.labelKey)}
        </button>
      ))}
    </div>
  );
}
