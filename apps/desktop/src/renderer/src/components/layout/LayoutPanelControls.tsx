import { useTranslation } from "react-i18next";
import { useSettingsStore } from "../../store/settings.js";
import { useUiStore } from "../../store/ui.js";
import { cn } from "../../lib/cn.js";
import { Icon } from "../ui/Icons.js";

interface LayoutPanelControlsProps {
  /** Show members-list toggle (channel views). */
  showMembersToggle?: boolean;
  className?: string;
}

/**
 * Compact layout toggles for Operations Desk + members panel.
 * Preferences live in machine settings (not ephemeral UI state).
 */
export function LayoutPanelControls({
  showMembersToggle = false,
  className,
}: LayoutPanelControlsProps) {
  const { t } = useTranslation();
  const operationsDeskCollapsed = useUiStore((s) => s.operationsDeskCollapsed);
  const machine = useSettingsStore((s) => s.machine);
  const updateMachine = useSettingsStore((s) => s.updateMachine);
  const showMemberList = machine?.showMemberList ?? true;

  return (
    <div className={cn("app-no-drag flex items-center gap-0.5", className)}>
      <button
        type="button"
        title={
          operationsDeskCollapsed
            ? t("layout.showOperationsDesk")
            : t("layout.hideOperationsDesk")
        }
        aria-label={
          operationsDeskCollapsed
            ? t("layout.showOperationsDesk")
            : t("layout.hideOperationsDesk")
        }
        aria-pressed={!operationsDeskCollapsed}
        onClick={() =>
          void updateMachine({ operationsDeskCollapsed: !operationsDeskCollapsed })
        }
        className={cn(
          "rounded-md border border-border p-1.5 text-content-faint transition-colors hover:bg-bg-hover hover:text-content",
          !operationsDeskCollapsed && "text-content",
        )}
      >
        <Icon name="inbox" size={13} />
      </button>
      {showMembersToggle && (
        <button
          type="button"
          title={
            showMemberList ? t("layout.hideMembers") : t("layout.showMembers")
          }
          aria-label={
            showMemberList ? t("layout.hideMembers") : t("layout.showMembers")
          }
          aria-pressed={showMemberList}
          onClick={() => void updateMachine({ showMemberList: !showMemberList })}
          className={cn(
            "rounded-md border border-border p-1.5 text-content-faint transition-colors hover:bg-bg-hover hover:text-content",
            showMemberList && "text-content",
          )}
        >
          <Icon name="team" size={13} />
        </button>
      )}
    </div>
  );
}
