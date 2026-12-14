import { formatImportantBadgeCount } from "@orrbit/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cn, colorFromString, initials } from "../../lib/cn.js";
import { buildWorkspaceContextMenu } from "../../lib/contextMenus.js";
import { useChatStore } from "../../store/chat.js";
import { useNotificationStore } from "../../store/notifications.js";
import { newTabClickProps } from "../../store/tabs.js";
import { useUiStore } from "../../store/ui.js";
import { useWorkspaceSettingsStore } from "../../store/workspaceSettings.js";
import { openContextMenu } from "../context-menu/ContextMenu.js";
import { CreateWorkspaceModal } from "../modals/CreateWorkspaceModal.js";
import { Icon } from "../ui/Icons.js";
import { OrrbitLogo } from "../ui/OrrbitLogo.js";

export function WorkspaceRail() {
  const { t } = useTranslation();
  const workspaces = useChatStore((state) => state.workspaces);
  const activeWorkspaceId = useChatStore((state) => state.activeWorkspaceId);
  const selectWorkspace = useChatStore((state) => state.selectWorkspace);
  const selectUiChannel = useUiStore((state) => state.selectChannel);
  const activeView = useUiStore((state) => state.activeView);
  const selectHome = useUiStore((state) => state.selectHome);
  const workspaceBadges = useNotificationStore((state) => state.summary.workspaces);
  const [createOpen, setCreateOpen] = useState(false);

  const activateWorkspace = async (workspaceId: string) => {
    await selectWorkspace(workspaceId);
    const channelId = useChatStore.getState().activeChannelId;
    if (channelId) selectUiChannel(channelId);
  };

  return (
    <aside className="flex h-full w-[52px] shrink-0 flex-col items-center border-r border-border bg-bg-sidebar py-2">
      <button
        type="button"
        title={`Orrbit · ${t("home.title")}`}
        aria-label={`Orrbit · ${t("home.title")}`}
        aria-current={activeView === "home" ? "page" : undefined}
        {...newTabClickProps(selectHome)}
        className={cn(
          "app-no-drag relative flex h-8 w-8 shrink-0 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand/60",
          activeView === "home" ? "bg-brand/15" : "hover:bg-bg-hover",
        )}
      >
        <OrrbitLogo size={28} className="rounded-md" />
        {activeView === "home" && (
          <span className="absolute -left-[11px] h-4 w-0.5 rounded-r bg-brand" />
        )}
      </button>

      <div className="my-2 h-px w-7 bg-border" />
      <div className="flex min-h-0 flex-1 flex-col items-center gap-1.5 overflow-y-auto px-1">
        {workspaces.map((workspace) => {
          const active = activeView === "workspace" && workspace.id === activeWorkspaceId;
          const badge = workspaceBadges[workspace.id];
          const mentionLabel = formatImportantBadgeCount(badge?.importantCount ?? 0);
          return (
            <button
              key={workspace.id}
              title={workspace.name}
              {...newTabClickProps(() => activateWorkspace(workspace.id))}
              onContextMenu={(event) => {
                if (workspace.id !== activeWorkspaceId) return;
                openContextMenu(event, buildWorkspaceContextMenu());
              }}
              onDoubleClick={() => {
                if (workspace.id === activeWorkspaceId) {
                  useWorkspaceSettingsStore.getState().openWorkspaceSettings("overview");
                }
              }}
              className={cn(
                "app-no-drag relative flex h-8 w-8 shrink-0 items-center justify-center rounded-md border text-[10px] font-bold tracking-wide text-white transition-colors",
                active
                  ? "border-brand shadow-[0_0_0_1px_rgba(91,124,250,.18)]"
                  : "border-border hover:border-content-faint",
              )}
              style={
                workspace.iconUrl ? undefined : { backgroundColor: colorFromString(workspace.name) }
              }
            >
              {workspace.iconUrl ? (
                <img
                  src={workspace.iconUrl}
                  alt=""
                  className="h-full w-full rounded-md object-cover"
                />
              ) : (
                initials(workspace.name)
              )}
              {active && <span className="absolute -left-[11px] h-4 w-0.5 rounded-r bg-brand" />}
              {mentionLabel ? (
                <span className="absolute -bottom-1 -right-1 min-w-[14px] rounded-full bg-danger px-0.5 text-center text-[9px] font-semibold leading-4 text-brand-fg">
                  {mentionLabel}
                </span>
              ) : badge?.hasUnread ? (
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-bg bg-danger" />
              ) : null}
            </button>
          );
        })}
      </div>

      <button
        title="Create workspace"
        onClick={() => setCreateOpen(true)}
        className="app-no-drag mt-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-dashed border-border text-content-faint transition-colors hover:border-brand hover:bg-brand/10 hover:text-brand"
      >
        <Icon name="plus" size={14} />
      </button>
      <CreateWorkspaceModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </aside>
  );
}
