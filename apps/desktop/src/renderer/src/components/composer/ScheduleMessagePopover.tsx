import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { Icon } from "../ui/Icons.js";

function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function ScheduleMessagePopover({
  value,
  maxDaysAhead,
  onChange,
  onClear,
}: {
  value: string | null;
  maxDaysAhead: number;
  onChange: (isoUtc: string, timezone: string) => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const minLocal = useMemo(() => toLocalInputValue(new Date(Date.now() + 60_000)), []);
  const maxLocal = useMemo(
    () => toLocalInputValue(new Date(Date.now() + maxDaysAhead * 86_400_000)),
    [maxDaysAhead],
  );

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const shortcuts = [
    {
      label: t("composer.laterToday", { defaultValue: "Later today" }),
      at: () => {
        const d = new Date();
        d.setHours(18, 0, 0, 0);
        if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
        return d;
      },
    },
    {
      label: t("composer.tomorrowMorning", { defaultValue: "Tomorrow morning" }),
      at: () => {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        d.setHours(9, 0, 0, 0);
        return d;
      },
    },
    {
      label: t("composer.nextWeek", { defaultValue: "Next week" }),
      at: () => {
        const d = new Date();
        d.setDate(d.getDate() + 7);
        d.setHours(9, 0, 0, 0);
        return d;
      },
    },
  ];

  const active = Boolean(value);

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "app-no-drag inline-flex items-center gap-1 rounded-md p-2 text-content-faint hover:bg-bg-hover hover:text-content",
          active && "bg-brand/15 text-brand hover:bg-brand/20 hover:text-brand",
        )}
        aria-expanded={open}
        aria-label={t("composer.schedule", { defaultValue: "Schedule" })}
        title={
          value
            ? t("composer.scheduledFor", {
                defaultValue: "Scheduled {{when}}",
                when: new Date(value).toLocaleString(),
              })
            : t("composer.schedule", { defaultValue: "Schedule" })
        }
      >
        <Icon name="clock" size={16} />
        {active && (
          <span className="max-w-[88px] truncate text-[10px] font-medium">
            {new Date(value!).toLocaleString([], {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-30 mb-1 w-64 rounded-lg border border-border bg-bg-panel p-3 shadow-lg">
          <p className="mb-2 text-[11px] text-content-faint">
            {t("composer.scheduleHint", { defaultValue: "Send later (server-authoritative)" })}
          </p>
          <div className="mb-2 flex flex-col gap-0.5">
            {shortcuts.map((item) => (
              <button
                key={item.label}
                type="button"
                className="rounded-md px-2 py-1.5 text-left text-[12px] text-content hover:bg-bg-hover"
                onClick={() => {
                  onChange(item.at().toISOString(), timezone);
                  setOpen(false);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <input
            type="datetime-local"
            min={minLocal}
            max={maxLocal}
            defaultValue={value ? toLocalInputValue(new Date(value)) : minLocal}
            onChange={(e) => {
              const local = new Date(e.target.value);
              if (!Number.isNaN(local.getTime())) {
                onChange(local.toISOString(), timezone);
              }
            }}
            className="w-full rounded-md border border-border bg-bg-raised px-2 py-1.5 text-[12px] text-content"
          />
          <div className="mt-2 flex justify-between">
            <button
              type="button"
              className="text-[11px] text-content-faint hover:text-content"
              onClick={() => {
                onClear();
                setOpen(false);
              }}
            >
              {t("composer.clearSchedule", { defaultValue: "Send now instead" })}
            </button>
            <button
              type="button"
              className="text-[11px] font-medium text-brand"
              onClick={() => setOpen(false)}
            >
              {t("common.done", { defaultValue: "Done" })}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
