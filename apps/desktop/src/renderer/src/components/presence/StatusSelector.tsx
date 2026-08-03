import type { ManualPresenceStatus } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { PresenceDot } from "./PresenceDot.js";

const selectableStatuses: {
  value: ManualPresenceStatus;
  labelKey: string;
}[] = [
  { value: "online", labelKey: "presence.online" },
  { value: "away", labelKey: "presence.away" },
  { value: "do_not_disturb", labelKey: "presence.do_not_disturb" },
  { value: "invisible", labelKey: "presence.invisible" },
];

const manualToDisplay = {
  online: "online",
  away: "away",
  do_not_disturb: "do_not_disturb",
  invisible: "offline",
} as const;

interface StatusSelectorProps {
  value: ManualPresenceStatus;
  onChange: (status: ManualPresenceStatus) => void;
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
          <PresenceDot
            status={manualToDisplay[item.value]}
            size={8}
            borderClassName="border-bg-panel"
          />
          {t(item.labelKey)}
        </button>
      ))}
    </div>
  );
}
