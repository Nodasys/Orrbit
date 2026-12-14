import { formatImportantBadgeCount } from "@orrbit/shared";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn, colorFromString, initials } from "../../lib/cn.js";
import { buildWorkspaceContextMenu } from "../../lib/contextMenus.js";
import { useChatStore } from "../../store/chat.js";
import { useDmStore } from "../../store/dm.js";
import { useNotificationStore } from "../../store/notifications.js";
import { newTabClickProps } from "../../store/tabs.js";
import { useUiStore } from "../../store/ui.js";
import { useWorkspaceSettingsStore } from "../../store/workspaceSettings.js";
import { openContextMenu } from "../context-menu/ContextMenu.js";
import { CreateWorkspaceModal } from "../modals/CreateWorkspaceModal.js";
import { UserStatusMenu } from "../presence/UserStatusMenu.js";
import { Icon } from "../ui/Icons.js";
import { OrrbitLogo } from "../ui/OrrbitLogo.js";

/**
 * App-wide navigation: global destinations (Home, Messages), then workspaces, then the
 * account menu. Visible in every authenticated view so the user never loses their bearings.
 */
export function WorkspaceRail() {
  const { t } = useTranslation();
  const workspaces = useChatStore((state) => state.workspaces);
  const activeWorkspaceId = useChatStore((state) => state.activeWorkspaceId);
  const selectWorkspace = useChatStore((state) => state.selectWorkspace);
  const selectUiChannel = useUiStore((state) => state.selectChannel);
  const activeView = useUiStore((state) => state.activeView);
  const selectHome = useUiStore((state) => state.selectHome);
  const selectDm = useUiStore((state) => state.selectDm);
  const workspaceBadges = useNotificationStore((state) => state.summary.workspaces);
  const dmBadges = useNotificationStore((state) => state.summary.dmConversations);
  const [createOpen, setCreateOpen] = useState(false);

  const dmImportant = Object.values(dmBadges).reduce((sum, badge) => sum + badge.importantCount, 0);
  const dmUnread = Object.values(dmBadges).some((badge) => badge.hasUnread);

  const activateWorkspace = async (workspaceId: string) => {
    await selectWorkspace(workspaceId);
    const channelId = useChatStore.getState().activeChannelId;
    if (channelId) selectUiChannel(channelId);
    else useUiStore.setState({ activeView: "workspace" });
  };

  const openMessages = () => {
    selectDm(useDmStore.getState().activeConversationId);
    void useDmStore.getState().loadConversations();
  };

  return (
    <aside
      aria-label={t("rail.label")}
      className="flex h-full w-[60px] shrink-0 flex-col items-center gap-1.5 bg-bg-sidebar py-2.5"
    >
      <RailItem
        label={`Orrbit · ${t("home.title")}`}
        active={activeView === "home"}
        clickProps={newTabClickProps(selectHome)}
      >
        <OrrbitLogo size={40} className="rounded-xl" />
      </RailItem>

      <RailItem
        label={t("navigation.messages")}
        active={activeView === "dm"}
        unread={dmUnread}
        badge={formatImportantBadgeCount(dmImportant)}
        clickProps={newTabClickProps(openMessages)}
      >
        <span
          className={cn(
            "flex h-10 w-10 items-center justify-center transition-[border-radius,background-color,color] duration-200",
            activeView === "dm"
              ? "rounded-xl bg-brand text-brand-fg"
              : "rounded-2xl bg-bg-hover text-content-muted group-hover:rounded-xl group-hover:bg-brand/90 group-hover:text-brand-fg",
          )}
        >
          <Icon name="message" size={19} />
        </span>
      </RailItem>

      <div className="my-0.5 h-px w-8 shrink-0 rounded-full bg-border" />

      <div className="scrollbar-none flex min-h-0 w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto">
        {workspaces.map((workspace) => {
          const active = activeView === "workspace" && workspace.id === activeWorkspaceId;
          const badge = workspaceBadges[workspace.id];
          return (
            <RailItem
              key={workspace.id}
              label={workspace.name}
              active={active}
              unread={badge?.hasUnread}
              badge={formatImportantBadgeCount(badge?.importantCount ?? 0)}
              clickProps={newTabClickProps(() => activateWorkspace(workspace.id))}
              onContextMenu={(event) => {
                if (workspace.id !== activeWorkspaceId) return;
                openContextMenu(event, buildWorkspaceContextMenu());
              }}
              onDoubleClick={() => {
                if (workspace.id === activeWorkspaceId) {
                  useWorkspaceSettingsStore.getState().openWorkspaceSettings("overview");
                }
              }}
            >
              <span
                className={cn(
                  "flex h-10 w-10 items-center justify-center overflow-hidden text-[13px] font-bold tracking-wide text-white transition-[border-radius] duration-200",
                  active ? "rounded-xl" : "rounded-2xl group-hover:rounded-xl",
                )}
                style={
                  workspace.iconUrl
                    ? undefined
                    : { backgroundColor: colorFromString(workspace.name) }
                }
              >
                {workspace.iconUrl ? (
                  <img src={workspace.iconUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  initials(workspace.name)
                )}
              </span>
            </RailItem>
          );
        })}

        <button
          type="button"
          title={t("rail.createWorkspace")}
          aria-label={t("rail.createWorkspace")}
          onClick={() => setCreateOpen(true)}
          className="app-no-drag flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-dashed border-border text-content-faint transition-[border-radius,border-color,background-color,color] duration-200 hover:rounded-xl hover:border-success hover:bg-success/10 hover:text-success"
        >
          <Icon name="plus" size={16} />
        </button>
      </div>

      <UserStatusMenu variant="avatar" preferredSide="right" align="end" bare />
      <CreateWorkspaceModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </aside>
  );
}

function RailItem({
  label,
  active,
  unread,
  badge,
  clickProps,
  onContextMenu,
  onDoubleClick,
  children,
}: {
  label: string;
  active: boolean;
  unread?: boolean;
  badge?: string | null;
  clickProps: ReturnType<typeof newTabClickProps>;
  onContextMenu?: (event: React.MouseEvent) => void;
  onDoubleClick?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="group relative flex w-full shrink-0 justify-center">
      {/* Left pill: grows from unread dot → hover → active, like a reading position. */}
      <span
        aria-hidden
        className={cn(
          "absolute left-0 top-1/2 w-1 -translate-y-1/2 rounded-r-full transition-all duration-150",
          active
            ? "h-8 bg-brand"
            : unread
              ? "h-2 bg-content group-hover:h-5"
              : "h-0 bg-content group-hover:h-5",
        )}
      />
      <button
        type="button"
        title={label}
        aria-label={label}
        aria-current={active ? "page" : undefined}
        {...clickProps}
        onContextMenu={onContextMenu}
        onDoubleClick={onDoubleClick}
        className={cn(
          "app-no-drag relative flex h-10 w-10 items-center justify-center rounded-xl outline-none transition-transform focus-visible:ring-2 focus-visible:ring-brand/60 active:translate-y-px",
          !active && "opacity-90 hover:opacity-100",
        )}
      >
        {children}
        {badge ? (
          <span className="absolute -bottom-1 -right-1 min-w-[18px] rounded-full border-[3px] border-bg-sidebar bg-danger px-1 text-center text-[10px] font-bold leading-3 text-white">
            {badge}
          </span>
        ) : null}
      </button>
    </div>
  );
}
