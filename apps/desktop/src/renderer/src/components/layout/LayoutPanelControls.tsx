import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { useUiStore } from "../../store/ui.js";
import { Icon } from "../ui/Icons.js";

/** Brings the workspace sidebar back. Renders nothing while the sidebar is visible. */
export function ShowSidebarButton({ className }: { className?: string }) {
  const { t } = useTranslation();
  const collapsed = useUiStore((s) => s.operationsDeskCollapsed);
  if (!collapsed) return null;
  return (
    <button
      type="button"
      title={t("layout.showOperationsDesk")}
      aria-label={t("layout.showOperationsDesk")}
      onClick={() => void useUiStore.getState().setOperationsDeskCollapsed(false)}
      className={cn(
        "app-no-drag shrink-0 rounded-md p-1.5 text-content-faint transition-colors hover:bg-bg-hover hover:text-content",
        className,
      )}
    >
      <Icon name="sidebar" size={16} />
    </button>
  );
}

/** Icon-only header action used by channel, conversation and DM headers. */
export function HeaderIconButton({
  icon,
  label,
  pressed,
  onClick,
  className,
}: {
  icon: Parameters<typeof Icon>[0]["name"];
  label: string;
  pressed?: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "app-no-drag shrink-0 rounded-md p-1.5 transition-colors hover:bg-bg-hover",
        pressed ? "text-content" : "text-content-faint hover:text-content",
        className,
      )}
    >
      <Icon name={icon} size={17} />
    </button>
  );
}
