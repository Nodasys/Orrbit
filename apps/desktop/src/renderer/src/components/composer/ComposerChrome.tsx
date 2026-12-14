import { type ButtonHTMLAttributes, forwardRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { composerSendButtonClass } from "../../lib/fieldStyles.js";
import { Icon, type IconName } from "../ui/Icons.js";

/** Context attached to the top of the composer card: reply target, quotes… */
export function ComposerBanner({
  icon,
  title,
  children,
  onClose,
  closeLabel,
}: {
  icon: IconName;
  title: ReactNode;
  children?: ReactNode;
  onClose: () => void;
  closeLabel?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex animate-slide-down items-start gap-2.5 border-b border-border-subtle px-3.5 py-2.5">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand">
        <Icon name={icon} size={13} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] text-content-muted">{title}</p>
        {children}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label={closeLabel ?? t("common.close")}
        title={closeLabel ?? t("common.close")}
        className="shrink-0 rounded-md p-1 text-content-faint transition-colors hover:bg-bg-hover hover:text-content"
      >
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

type ToolButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  label: string;
  icon?: IconName;
  active?: boolean;
  children?: ReactNode;
};

/** Square toolbar button used along the bottom of the composer. */
export const ComposerToolButton = forwardRef<HTMLButtonElement, ToolButtonProps>(
  function ComposerToolButton({ label, icon, active, children, className, ...props }, ref) {
    return (
      <button
        ref={ref}
        type="button"
        aria-label={label}
        title={label}
        className={cn(
          "app-no-drag relative inline-flex h-8 min-w-8 shrink-0 items-center justify-center rounded-lg px-1.5",
          "text-content-faint transition-colors duration-150 hover:bg-bg-hover hover:text-content",
          "disabled:pointer-events-none disabled:opacity-40",
          active && "bg-brand/10 text-brand hover:bg-brand/15 hover:text-brand",
          className,
        )}
        {...props}
      >
        {icon ? <Icon name={icon} size={17} /> : children}
      </button>
    );
  },
);

/** Pill summarising an active send option (schedule, expiry) with a way to drop it. */
export function ComposerChip({
  icon,
  label,
  onClick,
  onRemove,
  removeLabel,
}: {
  icon: IconName;
  label: string;
  onClick?: () => void;
  onRemove: () => void;
  removeLabel: string;
}) {
  return (
    <span className="inline-flex h-7 min-w-0 animate-pop-in items-center rounded-full bg-brand/10 text-[12px] font-medium text-brand">
      <button
        type="button"
        onClick={onClick}
        className="flex min-w-0 items-center gap-1.5 rounded-l-full py-1 pl-2.5 pr-1 hover:bg-brand/10"
      >
        <Icon name={icon} size={13} className="shrink-0" />
        <span className="truncate">{label}</span>
      </button>
      <button
        type="button"
        onClick={onRemove}
        aria-label={removeLabel}
        title={removeLabel}
        className="mr-1 rounded-full p-1 hover:bg-brand/15"
      >
        <Icon name="close" size={11} />
      </button>
    </span>
  );
}

/** Round "send" button; widens to a labelled pill when the message is scheduled. */
export function ComposerSendButton({
  disabled,
  scheduled,
  label,
  onClick,
}: {
  disabled: boolean;
  scheduled?: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(composerSendButtonClass, scheduled ? "px-3" : "w-8")}
    >
      <Icon name={scheduled ? "clock" : "arrowUp"} size={scheduled ? 14 : 17} />
      {scheduled && <span>{label}</span>}
    </button>
  );
}

/** Small character counter that only appears close to the limit. */
export function ComposerCharCount({ length, max }: { length: number; max: number }) {
  if (length < max * 0.8) return null;
  const over = length > max;
  return (
    <span
      className={cn(
        "animate-fade-in px-1 text-[11px] tabular-nums",
        over ? "font-semibold text-danger" : "text-content-faint",
      )}
    >
      {max - length}
    </span>
  );
}
