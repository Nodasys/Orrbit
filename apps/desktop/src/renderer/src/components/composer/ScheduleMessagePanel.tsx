import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import i18n from "../../i18n/index.js";
import { cn } from "../../lib/cn.js";
import { fieldClass } from "../../lib/fieldStyles.js";
import { Icon } from "../ui/Icons.js";

function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Short, human date for a scheduled send: just the time when it is today, the weekday within
 * the coming week, the full date beyond.
 */
export function formatScheduledAt(iso: string): string {
  const date = new Date(iso);
  const sameDay = date.toDateString() === new Date().toDateString();
  const withinWeek = date.getTime() - Date.now() < 6 * 86_400_000;
  return date.toLocaleString(i18n.language, {
    ...(sameDay
      ? {}
      : withinWeek
        ? { weekday: "short" }
        : { weekday: "short", day: "numeric", month: "short" }),
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Sub-panel of the composer "more" menu: pick when a message goes out. */
export function ScheduleMessagePanel({
  value,
  maxDaysAhead,
  onChange,
  onClear,
}: {
  value: string | null;
  maxDaysAhead: number;
  onChange: (isoUtc: string, timezone: string, close: boolean) => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const minLocal = useMemo(() => toLocalInputValue(new Date(Date.now() + 60_000)), []);
  const maxLocal = useMemo(
    () => toLocalInputValue(new Date(Date.now() + maxDaysAhead * 86_400_000)),
    [maxDaysAhead],
  );

  const shortcuts = useMemo(() => {
    // "Later today" means 18:00, or three hours from now on the hour once that has passed;
    // it disappears late in the evening instead of quietly meaning tomorrow.
    const laterToday = new Date();
    laterToday.setHours(18, 0, 0, 0);
    if (laterToday.getTime() - Date.now() < 30 * 60_000) {
      laterToday.setTime(Date.now() + 3 * 3_600_000);
      laterToday.setMinutes(0, 0, 0);
    }
    const laterTodayFits = laterToday.toDateString() === new Date().toDateString();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);
    const nextWeek = new Date();
    nextWeek.setDate(nextWeek.getDate() + 7);
    nextWeek.setHours(9, 0, 0, 0);
    return [
      ...(laterTodayFits
        ? [{ label: t("composer.laterToday", { defaultValue: "Later today" }), at: laterToday }]
        : []),
      { label: t("composer.tomorrowMorning", { defaultValue: "Tomorrow morning" }), at: tomorrow },
      { label: t("composer.nextWeek", { defaultValue: "Next week" }), at: nextWeek },
    ];
  }, [t]);

  return (
    <div className="space-y-1">
      {shortcuts.map((item) => {
        const iso = item.at.toISOString();
        const selected = value === iso;
        return (
          <button
            key={item.label}
            type="button"
            className={cn(
              "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors hover:bg-bg-hover",
              selected ? "text-brand" : "text-content",
            )}
            onClick={() => onChange(iso, timezone, true)}
          >
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            <span className="shrink-0 text-[12px] text-content-faint">
              {formatScheduledAt(iso)}
            </span>
            {selected && <Icon name="check" size={14} className="shrink-0" />}
          </button>
        );
      })}
      <div className="px-1 pb-1 pt-1.5">
        <p className="mb-1.5 text-[11px] font-medium text-content-faint">
          {t("composer.customTime", { defaultValue: "Custom date and time" })}
        </p>
        <input
          type="datetime-local"
          min={minLocal}
          max={maxLocal}
          defaultValue={value ? toLocalInputValue(new Date(value)) : minLocal}
          onChange={(event) => {
            const local = new Date(event.target.value);
            if (!Number.isNaN(local.getTime())) onChange(local.toISOString(), timezone, false);
          }}
          className={cn(fieldClass, "h-9 w-full text-[13px]")}
        />
      </div>
      {value && (
        <button
          type="button"
          className="mt-1 flex w-full items-center gap-2 rounded-lg border-t border-border-subtle px-2.5 py-2 text-left text-[13px] text-content-muted hover:bg-bg-hover hover:text-content"
          onClick={onClear}
        >
          <Icon name="send" size={14} />
          {t("composer.clearSchedule", { defaultValue: "Send now instead" })}
        </button>
      )}
    </div>
  );
}
