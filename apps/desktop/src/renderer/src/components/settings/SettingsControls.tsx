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
import { pushDismissHandler } from "../../commands/dismiss.js";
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
  bare = false,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  action?: ReactNode;
  /** Lay children on the page instead of inside one card (boards, lists of cards). */
  bare?: boolean;
}) {
  const repeatsPageTitle = useContext(SettingsPageTitleContext) === title;
  return (
    <section className="flex flex-col gap-3">
      <div
        className={cn(
          "flex flex-wrap items-start justify-between gap-3",
          repeatsPageTitle && !description && !action && "hidden",
        )}
      >
        <div className="min-w-0 flex-1">
          {!repeatsPageTitle && (
            <h2 className="text-[15px] font-semibold tracking-tight text-content">{title}</h2>
          )}
          {description && (
            <p
              className={cn(
                "text-[13px] leading-5 text-content-muted [overflow-wrap:anywhere]",
                !repeatsPageTitle && "mt-0.5",
              )}
            >
              {description}
            </p>
          )}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {bare ? (
        <div className="flex flex-col gap-3">{children}</div>
      ) : (
        <SettingsCard>{children}</SettingsCard>
      )}
    </section>
  );
}

export function SettingsCard({ children }: { children: ReactNode }) {
  return (
    <div className="settings-section-card overflow-hidden rounded-xl border border-border-subtle bg-bg-raised">
      {children}
    </div>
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
          className="settings-row__label-text text-[14px] font-medium text-content"
        >
          {label}
        </label>
        {description && (
          <p className="settings-row__description text-[12.5px] leading-[18px] text-content-faint">
            {description}
          </p>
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
          "group/switch relative inline-flex h-[22px] w-10 shrink-0 items-center rounded-full transition-colors duration-200",
          "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 focus-visible:ring-offset-2 focus-visible:ring-offset-bg-raised",
          checked ? "bg-brand" : "bg-content-faint/35 hover:bg-content-faint/50",
          disabled && "cursor-not-allowed opacity-50",
        )}
      >
        <span
          className={cn(
            "inline-block h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.35)] transition-[transform,width] duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-active/switch:w-[22px]",
            checked ? "translate-x-5 group-active/switch:translate-x-4" : "translate-x-0.5",
          )}
        />
        <span className="sr-only">{label}</span>
      </button>
    </SettingsRow>
  );
}

/** Consistent presentation for planned-but-unavailable settings. */
export function ComingLaterRow({ label, reason }: { label: string; reason: string }) {
  const { t } = useTranslation();
  return (
    <div className="settings-row opacity-80">
      <div className="settings-row__label">
        <p className="settings-row__label-text text-[14px] font-medium text-content-muted">
          {label}
        </p>
        <p className="settings-row__description text-[12.5px] text-content-faint">{reason}</p>
      </div>
      <div className="settings-row__control settings-row__control--compact">
        <span className="rounded-full bg-bg-hover px-2.5 py-0.5 text-[11px] font-medium text-content-faint">
          {t("settings.comingLater")}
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
  const { t } = useTranslation();
  return (
    <SettingsRow label={label} description={description} controlCompact>
      <Button size="sm" variant="subtle" onClick={onClick}>
        {t("common.open")}
        <Icon name="chevron" size={12} />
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
  if (options.length >= 2 && options.length <= 3 && options.every((o) => o.label.length <= 14)) {
    return (
      <SettingsRow label={label} description={description} controlCompact>
        <SegmentedControl
          label={label}
          value={value}
          options={options}
          disabled={disabled}
          onChange={onChange}
        />
      </SettingsRow>
    );
  }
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
          style={
            {
              "--range-fill": `${((value - min) / (max - min || 1)) * 100}%`,
            } as React.CSSProperties
          }
          className="settings-range min-w-0 w-full flex-1 disabled:opacity-50"
        />
        <span className="w-12 shrink-0 rounded-md bg-bg-hover py-0.5 text-center text-[11.5px] font-medium tabular-nums text-content-muted">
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
    state === "error"
      ? "bg-danger/10 text-danger"
      : state === "saved"
        ? "bg-success/10 text-success"
        : "bg-bg-hover text-content-muted";
  return (
    <p
      className={cn(
        "flex animate-fade-in items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium",
        tone,
      )}
      role="status"
      aria-live="polite"
    >
      {state === "saving" ? (
        <span className="h-2.5 w-2.5 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" />
      ) : (
        <Icon name={state === "saved" ? "check" : "alert"} size={12} />
      )}
      {label}
    </p>
  );
}

export function UnavailableBanner({ title, reason }: { title: string; reason: string }) {
  return (
    <div
      className="flex items-start gap-3 rounded-xl border border-border-subtle bg-bg-raised px-4 py-3.5"
      role="status"
    >
      <Icon name="info" size={16} className="mt-0.5 shrink-0 text-content-faint" />
      <div className="min-w-0">
        <p className="text-[14px] font-medium text-content">{title}</p>
        <p className="mt-0.5 text-[12.5px] text-content-muted">{reason}</p>
      </div>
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
        <h3 className="text-[15px] font-semibold text-danger">{title}</h3>
        {description && <p className="mt-0.5 text-[13px] text-content-muted">{description}</p>}
      </div>
      <div className="overflow-hidden rounded-xl border border-danger/25 bg-danger/[0.04]">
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
  cancelLabel,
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
  const { t } = useTranslation();
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      if (dialogRef.current) focusableElements(dialogRef.current).at(0)?.focus();
    }, 0);
    // Escape closes this dialog first, not the settings page underneath it.
    const unregister = pushDismissHandler(() => {
      onCancel();
      return true;
    });
    return () => {
      window.clearTimeout(timer);
      unregister();
      previous?.focus();
    };
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex animate-fade-in items-center justify-center bg-overlay/60 p-4 backdrop-blur-[2px]"
      onMouseDown={onCancel}
      role="presentation"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-md animate-pop-in overflow-hidden rounded-2xl border border-border bg-bg-panel shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        onKeyDown={(event) => trapTabKey(event.currentTarget, event)}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="px-6 pb-2 pt-5">
          <h2 id={titleId} className="text-[17px] font-semibold text-content">
            {title}
          </h2>
          {description && (
            <p id={descriptionId} className="mt-1.5 text-[13.5px] leading-5 text-content-muted">
              {description}
            </p>
          )}
        </div>
        {children && <div className="px-6 py-3">{children}</div>}
        <div className="mt-2 flex justify-end gap-2 bg-bg-raised px-6 py-3.5">
          <Button autoFocus variant="ghost" onClick={onCancel} disabled={loading}>
            {cancelLabel ?? t("common.cancel")}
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
  const { t } = useTranslation();
  return (
    <article className="flex flex-col gap-3 border-b border-border-subtle px-[18px] py-3.5 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-bg-hover text-content-muted">
          <Icon name="user" size={16} />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-sm font-medium text-content">{title}</h3>
            {current && (
              <span className="rounded-full bg-brand/15 px-2 py-0.5 text-[11px] font-medium text-brand">
                {t("settings.badges.current")}
              </span>
            )}
            {trusted && (
              <span className="rounded-full bg-bg-hover px-2 py-0.5 text-[11px] font-medium text-content-muted">
                {t("settings.badges.trusted")}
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
  const { t } = useTranslation();
  return (
    <article className="flex flex-col gap-3 border-b border-border-subtle px-[18px] py-3.5 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium text-content">{name}</h3>
          {!available && (
            <span className="rounded-full bg-bg-hover px-2 py-0.5 text-[11px] font-medium text-content-faint">
              {t("settings.badges.unavailable")}
            </span>
          )}
          {available && connected && (
            <span className="rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-medium text-success">
              {t("settings.badges.connected")}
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

/** Pill segmented control with a sliding highlight, for 2–3 short mutually exclusive options. */
export function SegmentedControl({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled}
      className={cn(
        "relative grid rounded-lg bg-bg p-0.5 ring-1 ring-inset ring-border-subtle",
        disabled && "pointer-events-none opacity-50",
      )}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden
        className="absolute inset-y-0.5 left-0.5 rounded-md bg-bg-hover shadow-sm ring-1 ring-inset ring-border transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          width: `calc((100% - 4px) / ${options.length})`,
          transform: `translateX(${index * 100}%)`,
        }}
      />
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "relative z-10 whitespace-nowrap rounded-md px-3 py-1 text-[12.5px] font-medium transition-colors duration-150",
              active ? "text-content" : "text-content-faint hover:text-content-muted",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
