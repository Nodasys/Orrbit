import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { Icon } from "../ui/Icons.js";

/** Overflow menu for secondary composer actions (GIF, spoiler, schedule, temporary…). */
export function ComposerMoreMenu({
  disabled,
  children,
  activeCount = 0,
}: {
  disabled?: boolean;
  children: ReactNode;
  /** Number of active options (schedule/temporary) — shows a badge. */
  activeCount?: number;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div className="relative shrink-0" ref={rootRef}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "app-no-drag relative rounded-md p-2 text-content-faint hover:bg-bg-hover hover:text-content disabled:opacity-40",
          open && "bg-bg-hover text-content",
          activeCount > 0 && "text-brand",
        )}
        aria-expanded={open}
        aria-label={t("composer.moreOptions", { defaultValue: "More options" })}
        title={t("composer.moreOptions", { defaultValue: "More options" })}
      >
        <Icon name="menu" size={16} />
        {activeCount > 0 && (
          <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-brand" />
        )}
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-40 mb-1 flex min-w-[11rem] flex-col gap-0.5 rounded-lg border border-border bg-bg-panel p-1.5 shadow-lg">
          {children}
        </div>
      )}
    </div>
  );
}

export function ComposerMoreItem({
  icon,
  label,
  onClick,
  disabled,
  active,
  trailing,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  trailing?: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-content hover:bg-bg-hover disabled:opacity-40",
        active && "bg-brand/10 text-brand",
      )}
    >
      <span className="flex h-5 w-5 shrink-0 items-center justify-center text-content-muted">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trailing}
    </button>
  );
}
