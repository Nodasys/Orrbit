import {
  createContext,
  type InputHTMLAttributes,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
} from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { fieldClass, selectFieldClass } from "../../lib/fieldStyles.js";
import { focusableElements, trapTabKey } from "../../lib/focus.js";
import { Button } from "../ui/Button.js";
import { Icon } from "../ui/Icons.js";

/** The settings page heading; a section repeating it shows only its description. */
export const SettingsPageTitleContext = createContext<string | null>(null);

export function SettingsSection({
  title,
  description,
  children,
  action,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  const repeatsPageTitle = useContext(SettingsPageTitleContext) === title;
  return (
    <section className="flex flex-col gap-4">
      <div
        className={cn(
          "flex flex-wrap items-start justify-between gap-3",
          repeatsPageTitle && !description && !action && "hidden",
        )}
      >
        <div className="min-w-0 flex-1">
          {!repeatsPageTitle && <h2 className="text-base font-semibold text-content">{title}</h2>}
          {description && (
            <p
              className={cn(
                "text-sm text-content-muted [overflow-wrap:anywhere]",
                !repeatsPageTitle && "mt-1",
              )}
            >
              {description}
            </p>
          )}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <div className="settings-section-card rounded-lg border border-border bg-bg-panel">
        {children}
      </div>
    </section>
  );
}

export function SettingsRow({
  label,
  description,
  htmlFor,
  children,
  className,
  controlCompact,
}: {
  label: string;
  description?: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
  /** Use for toggles / small controls that should not stretch. */
  controlCompact?: boolean;
}) {
  return (
    <div className={cn("settings-row", className)}>
      <div className="settings-row__label">
        <label
          htmlFor={htmlFor}
          className="settings-row__label-text text-sm font-medium text-content"
        >
          {label}
        </label>
        {description && (
          <p className="settings-row__description text-xs text-content-muted">{description}</p>
        )}
      </div>
      <div
        className={cn("settings-row__control", controlCompact && "settings-row__control--compact")}
      >
        {children}
      </div>
    </div>
  );
}

export function ToggleRow({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <SettingsRow label={label} description={description} htmlFor={id} controlCompact>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-disabled={disabled}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
          "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
          checked ? "bg-brand" : "bg-border",
          disabled && "cursor-not-allowed opacity-50",
        )}
      >
        <span
          className={cn(
            "inline-block h-4 w-4 transform rounded-full bg-white transition-transform",
            checked ? "translate-x-6" : "translate-x-1",
          )}
        />
        <span className="sr-only">{label}</span>
      </button>
    </SettingsRow>
  );
}

/** Consistent presentation for planned-but-unavailable settings. */
export function ComingLaterRow({ label, reason }: { label: string; reason: string }) {
  return (
    <div className="settings-row opacity-80">
      <div className="settings-row__label">
        <p className="settings-row__label-text text-sm font-medium text-content-muted">{label}</p>
        <p className="settings-row__description text-xs text-content-faint">{reason}</p>
      </div>
      <div className="settings-row__control settings-row__control--compact">
        <span className="rounded border border-border px-2 py-1 text-[10px] font-medium uppercase tracking-wide text-content-faint">
          Coming later
        </span>
      </div>
    </div>
  );
}

export function SectionNavLink({
  label,
  description,
  onClick,
}: {
  label: string;
  description?: string;
  onClick: () => void;
}) {
  return (
    <SettingsRow label={label} description={description}>
      <Button size="sm" variant="subtle" onClick={onClick}>
        Open
      </Button>
    </SettingsRow>
  );
}

export function SelectRow({
  label,
  description,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  description?: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <SettingsRow label={label} description={description} htmlFor={id}>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          selectFieldClass,
          "min-h-9 w-full max-w-full min-w-0 truncate py-1.5 text-sm leading-5 disabled:opacity-50",
        )}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </SettingsRow>
  );
}

export function SliderRow({
  label,
  description,
  value,
  min,
  max,
  step = 1,
  formatValue,
  disabled,
  onChange,
}: {
  label: string;
  description?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  formatValue?: (value: number) => string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const display = formatValue ? formatValue(value) : String(value);
  return (
    <SettingsRow label={label} description={description} htmlFor={id}>
      <div className="flex min-w-0 w-full items-center gap-3">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(Number(event.target.value))}
          className="h-2 min-w-0 w-full flex-1 accent-brand disabled:opacity-50"
        />
        <span className="w-12 shrink-0 text-right text-xs tabular-nums text-content-muted">
          {display}
        </span>
      </div>
    </SettingsRow>
  );
}

export function TextFieldRow({
  label,
  description,
  value,
  type = "text",
  placeholder,
  disabled,
  multiline,
  onChange,
  onBlur,
}: {
  label: string;
  description?: string;
  value: string;
  type?: InputHTMLAttributes<HTMLInputElement>["type"];
  placeholder?: string;
  disabled?: boolean;
  multiline?: boolean;
  onChange: (value: string) => void;
  onBlur?: () => void;
}) {
  const id = useId();

  return (
    <SettingsRow label={label} description={description} htmlFor={id}>
      {multiline ? (
        <textarea
          id={id}
          rows={3}
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          className={cn(
            fieldClass,
            "min-h-[4.5rem] w-full max-w-full resize-y disabled:opacity-50",
          )}
        />
      ) : (
        <input
          id={id}
          type={type}
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          className={cn(fieldClass, "min-h-9 w-full max-w-full disabled:opacity-50")}
        />
      )}
    </SettingsRow>
  );
}

export function SaveFeedback({ state }: { state: "idle" | "saving" | "saved" | "error" }) {
  const { t } = useTranslation();
  if (state === "idle") return null;
  const label =
    state === "saving"
      ? t("common.saving")
      : state === "saved"
        ? t("common.saved")
        : t("common.errorSave");
  const tone =
    state === "error" ? "text-danger" : state === "saved" ? "text-success" : "text-content-muted";
  return (
    <p className={cn("text-xs", tone)} role="status" aria-live="polite">
      {label}
    </p>
  );
}

export function UnavailableBanner({ title, reason }: { title: string; reason: string }) {
  return (
    <div className="rounded-lg border border-border bg-bg px-4 py-3" role="status">
      <p className="text-sm font-medium text-content">{title}</p>
      <p className="mt-1 text-xs text-content-muted">{reason}</p>
    </div>
  );
}

export function DangerZone({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-semibold text-danger">{title}</h3>
        {description && <p className="mt-1 text-xs text-content-muted">{description}</p>}
      </div>
      <div className="overflow-hidden rounded-lg border border-danger/30 bg-danger/5">
        {children}
      </div>
    </section>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  destructive,
  loading,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      if (dialogRef.current) focusableElements(dialogRef.current).at(0)?.focus();
    }, 0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-overlay/60 p-4"
      onMouseDown={onCancel}
      role="presentation"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-md rounded-lg border border-border bg-bg-panel shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        onKeyDown={(event) => trapTabKey(event.currentTarget, event)}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="border-b border-border px-5 py-4">
          <h2 id={titleId} className="text-base font-semibold text-content">
            {title}
          </h2>
          {description && (
            <p id={descriptionId} className="mt-1 text-sm text-content-muted">
              {description}
            </p>
          )}
        </div>
        {children && <div className="px-5 py-4">{children}</div>}
        <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
          <Button autoFocus variant="ghost" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? "danger" : "primary"}
            loading={loading}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function DeviceCard({
  title,
  subtitle,
  meta,
  current,
  trusted,
  actions,
}: {
  title: ReactNode;
  subtitle?: string;
  meta?: string;
  current?: boolean;
  trusted?: boolean;
  actions?: ReactNode;
}) {
  return (
    <article className="flex flex-col gap-3 border-b border-border px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-bg text-content-muted">
          <Icon name="user" size={16} />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-sm font-medium text-content">{title}</h3>
            {current && (
              <span className="rounded bg-brand/15 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-brand">
                Current
              </span>
            )}
            {trusted && (
              <span className="rounded bg-bg-hover px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-content-muted">
                Trusted login session
              </span>
            )}
          </div>
          {subtitle && <p className="mt-0.5 truncate text-xs text-content-muted">{subtitle}</p>}
          {meta && <p className="mt-0.5 text-[11px] text-content-faint">{meta}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </article>
  );
}

export function IntegrationCard({
  name,
  description,
  available,
  reason,
  connected,
  action,
}: {
  name: string;
  description: string;
  available: boolean;
  reason?: string;
  connected?: boolean;
  action?: ReactNode;
}) {
  return (
    <article className="flex flex-col gap-3 border-b border-border px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium text-content">{name}</h3>
          {!available && (
            <span className="rounded bg-bg-hover px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-content-faint">
              Unavailable
            </span>
          )}
          {available && connected && (
            <span className="rounded bg-success/15 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-success">
              Connected
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs text-content-muted">
          {!available && reason ? reason : description}
        </p>
      </div>
      {available && action}
    </article>
  );
}
