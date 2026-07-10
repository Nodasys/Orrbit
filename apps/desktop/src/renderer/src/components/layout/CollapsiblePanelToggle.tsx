import { useTranslation } from "react-i18next";
import { Icon } from "../ui/Icons.js";
import { cn } from "../../lib/cn.js";

interface CollapsiblePanelToggleProps {
  collapsed: boolean;
  onToggle: () => void;
  className?: string;
}

export function CollapsiblePanelToggle({
  collapsed,
  onToggle,
  className,
}: CollapsiblePanelToggleProps) {
  const { t } = useTranslation();
  const label = collapsed ? t("layout.showConversations") : t("layout.hideConversations");

  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-expanded={!collapsed}
      onClick={onToggle}
      className={cn(
        "rounded-md border border-border p-1.5 text-content-faint transition-colors hover:bg-bg-hover hover:text-content",
        className,
      )}
    >
      <Icon
        name="chevron"
        size={13}
        className={cn(collapsed && "rotate-180")}
      />
    </button>
  );
}
