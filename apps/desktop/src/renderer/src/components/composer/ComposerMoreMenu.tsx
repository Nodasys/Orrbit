import { type ReactNode, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { Icon } from "../ui/Icons.js";
import { ComposerToolButton } from "./ComposerChrome.js";

/**
 * Overflow menu for secondary composer actions (spoiler, schedule, expiry…). Controlled so
 * the composer can open it straight on a sub-panel, e.g. from the "scheduled" chip.
 */
export function ComposerMoreMenu({
  open,
  onOpenChange,
  view,
  disabled,
  activeCount = 0,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Identifies the panel shown, so switching panels replays the enter animation. */
  view: string;
  disabled?: boolean;
  /** Number of active options (schedule/temporary): shows a dot on the trigger. */
  activeCount?: number;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onOpenChange(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange]);

  const label = t("composer.moreOptions", { defaultValue: "More options" });
  return (
    <div className="relative shrink-0" ref={rootRef}>
      <ComposerToolButton
        label={label}
        icon="more"
        disabled={disabled}
        active={open}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => onOpenChange(!open)}
      />
      {activeCount > 0 && !open && (
        <span className="pointer-events-none absolute right-1 top-1 h-2 w-2 rounded-full border-2 border-bg-raised bg-brand" />
      )}
      {open && (
        <div
          role="menu"
          className="absolute bottom-full left-0 z-40 mb-2 w-72 origin-bottom-left animate-pop-in rounded-xl border border-border bg-bg-panel p-1.5 shadow-theme"
        >
          <div key={view} className="animate-fade-in">
            {children}
          </div>
        </div>
      )}
    </div>
  );
}

export function ComposerMoreItem({
  icon,
  label,
  hint,
  onClick,
  disabled,
  active,
  submenu,
}: {
  icon: ReactNode;
  label: string;
  /** Secondary line, e.g. the current value of a sub-panel. */
  hint?: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  /** Shows a chevron: the item opens a sub-panel. */
  submenu?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className="group flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] text-content transition-colors hover:bg-bg-hover disabled:opacity-40"
    >
      <span
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-bg-hover text-content-muted transition-colors group-hover:text-content",
          active && "bg-brand/15 text-brand group-hover:text-brand",
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {hint && (
          <span
            className={cn(
              "block truncate text-[11px]",
              active ? "text-brand" : "text-content-faint",
            )}
          >
            {hint}
          </span>
        )}
      </span>
      {submenu && <Icon name="chevron" size={13} className="shrink-0 text-content-faint" />}
    </button>
  );
}

/** Title row of a sub-panel, with a way back to the main list. */
export function ComposerMenuHeader({ title, onBack }: { title: string; onBack: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="mb-1 flex items-center gap-1 border-b border-border-subtle pb-1.5">
      <button
        type="button"
        onClick={onBack}
        aria-label={t("common.back")}
        title={t("common.back")}
        className="rounded-md p-1 text-content-faint hover:bg-bg-hover hover:text-content"
      >
        <Icon name="chevron" size={14} className="rotate-180" />
      </button>
      <p className="text-[13px] font-semibold text-content">{title}</p>
    </div>
  );
}
