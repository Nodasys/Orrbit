import { type ConversationFilter, formatImportantBadgeCount } from "@orrbit/shared";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import {
  buildChannelContextMenu,
  buildChannelsSectionContextMenu,
  buildConversationsSectionContextMenu,
  buildFoldersSectionContextMenu,
  buildWorkspaceContextMenu,
} from "../../lib/contextMenus.js";
import { useChatStore } from "../../store/chat.js";
import { useConversationStore } from "../../store/conversations.js";
import { useNotificationStore } from "../../store/notifications.js";
import { runWithNewTab } from "../../store/tabs.js";
import { useUiStore } from "../../store/ui.js";
import { useVoiceStore } from "../../store/voice.js";
import { openContextMenu, openDropdownMenu } from "../context-menu/ContextMenu.js";
import { CreateChannelModal } from "../modals/CreateChannelModal.js";
import { WorkspaceSearchButton } from "../search/WorkspaceSearch.js";
import { ChannelIcon } from "../ui/ChannelIcon.js";
import { Icon, type IconName } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";
import { VoiceChannelParticipants } from "../voice/VoiceChannelParticipants.js";

const filters: Array<{ value: ConversationFilter; labelKey: string; icon: IconName }> = [
  { value: "mine", labelKey: "navigation.myInbox", icon: "inbox" },
  { value: "all", labelKey: "navigation.allConversations", icon: "message" },
  { value: "mentions", labelKey: "navigation.mentions", icon: "at" },
  { value: "participating", labelKey: "navigation.participating", icon: "team" },
  { value: "unattended", labelKey: "navigation.unattended", icon: "activity" },
  { value: "unassigned", labelKey: "navigation.unassigned", icon: "user" },
];

type SectionId = "channels" | "inbox" | "folders";
const COLLAPSED_KEY = "orrbit.sidebar.collapsedSections";

function readCollapsed(): SectionId[] {
  try {
    const value = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]");
    return Array.isArray(value)
      ? (value.filter((item) => typeof item === "string") as SectionId[])
      : [];
  } catch {
    return [];
  }
}

export function NavigationSidebar() {
  const { t } = useTranslation();
  const workspaces = useChatStore((state) => state.workspaces);
  const workspaceId = useChatStore((state) => state.activeWorkspaceId);
  const channels = useChatStore((state) => state.channels);
  const loadingChannels = useChatStore((state) => state.loadingChannels);
  const selectChannel = useChatStore((state) => state.selectChannel);
  const activeSelection = useUiStore((state) => state.activeSelection);
  const selectUiChannel = useUiStore((state) => state.selectChannel);
  const setFilters = useConversationStore((state) => state.setFilters);
  const filtersState = useConversationStore((state) => state.filters);
  const conversations = useConversationStore((state) => state.conversations);
  const channelBadges = useNotificationStore((state) => state.summary.channels);
  const createChannelOpen = useUiStore((state) => state.createChannelOpen);
  const setCreateChannelOpen = useUiStore((state) => state.setCreateChannelOpen);
  const voiceChannelId = useVoiceStore((state) =>
    state.session.state !== "disconnected" ? state.session.channelId : null,
  );
  const [collapsed, setCollapsed] = useState<SectionId[]>(readCollapsed);

  const workspace = workspaces.find((item) => item.id === workspaceId);
  const conversationsEnabled = workspace?.conversationsEnabled ?? true;
  const foldersEnabled = workspace?.foldersEnabled ?? true;
  // The inbox is "open" whenever no channel is: only then do its filters mean something.
  const inboxActive = activeSelection?.kind !== "channel";

  const folders = useMemo(
    () =>
      Array.from(
        new Map(
          conversations
            .filter((conversation) => conversation.folder)
            .map((conversation) => [conversation.folder!.id, conversation.folder!]),
        ).values(),
      ).sort((a, b) => a.sortOrder - b.sortOrder),
    [conversations],
  );

  const toggleSection = (id: SectionId) => {
    setCollapsed((current) => {
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
      } catch {
        /* preference only */
      }
      return next;
    });
  };

  const chooseFilter = async (filter: ConversationFilter, folderId?: string) => {
    useUiStore.getState().showInbox();
    await setFilters({ filter, folderId });
  };

  const chooseChannel = async (channelId: string) => {
    useUiStore.setState({ activeView: "workspace" });
    await selectChannel(channelId);
    selectUiChannel(channelId);
  };

  return (
    <aside className="ops-desk flex h-full w-[236px] shrink-0 flex-col border-r border-border-subtle bg-bg-raised">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b border-border-subtle px-2">
        <button
          type="button"
          aria-haspopup="menu"
          onClick={(event) => openDropdownMenu(event.currentTarget, buildWorkspaceContextMenu())}
          onContextMenu={(event) => openContextMenu(event, buildWorkspaceContextMenu())}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1.5 text-left hover:bg-bg-hover"
        >
          <span className="truncate text-[15px] font-semibold text-content">
            {workspace?.name ?? "Orrbit"}
          </span>
          <Icon name="chevron" size={14} className="shrink-0 rotate-90 text-content-faint" />
        </button>
        <button
          type="button"
          title={t("layout.hideOperationsDesk")}
          aria-label={t("layout.hideOperationsDesk")}
          onClick={() => void useUiStore.getState().setOperationsDeskCollapsed(true)}
          className="shrink-0 rounded-md p-1.5 text-content-faint hover:bg-bg-hover hover:text-content"
        >
          <Icon name="sidebar" size={16} />
        </button>
      </div>

      <div className="px-2.5 pb-1 pt-2.5">
        <WorkspaceSearchButton />
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <NavSection
          title={t("navigation.channels")}
          collapsed={collapsed.includes("channels")}
          onToggle={() => toggleSection("channels")}
          onContextMenu={(event) => openContextMenu(event, buildChannelsSectionContextMenu())}
          action={
            <button
              type="button"
              title={t("navigation.createChannel")}
              aria-label={t("navigation.createChannel")}
              onClick={() => setCreateChannelOpen(true)}
              className="rounded p-0.5 text-content-faint opacity-0 hover:bg-bg-hover hover:text-content focus-visible:opacity-100 group-hover/section:opacity-100"
            >
              <Icon name="plus" size={14} />
            </button>
          }
        >
          {loadingChannels ? (
            <div className="flex justify-center py-3">
              <Spinner className="h-4 w-4" />
            </div>
          ) : channels.length ? (
            channels.map((channel) => {
              const badge = channelBadges[channel.id];
              const isVoiceish = channel.kind === "VOICE" || channel.kind === "STAGE";
              const active =
                (activeSelection?.kind === "channel" && activeSelection.id === channel.id) ||
                voiceChannelId === channel.id;
              // A collapsed section still surfaces what needs attention.
              if (
                collapsed.includes("channels") &&
                !active &&
                !badge?.hasUnread &&
                !badge?.importantCount
              ) {
                return null;
              }
              return (
                <div key={channel.id}>
                  <NavButton
                    icon={
                      <ChannelIcon
                        kind={channel.kind}
                        type={channel.type}
                        size={16}
                        className={active ? "text-content" : "text-content-faint"}
                      />
                    }
                    label={channel.name}
                    active={active}
                    importantCount={badge?.importantCount}
                    hasUnread={badge?.hasUnread}
                    onClick={(event) => void runWithNewTab(event, () => chooseChannel(channel.id))}
                    onAuxClick={(event) => {
                      if (event.button === 1) {
                        void runWithNewTab(event, () => chooseChannel(channel.id));
                      }
                    }}
                    onContextMenu={(event) =>
                      openContextMenu(event, buildChannelContextMenu(channel))
                    }
                  />
                  {isVoiceish && (
                    <VoiceChannelParticipants
                      channelId={channel.id}
                      channelName={channel.name}
                      workspaceId={workspaceId}
                    />
                  )}
                </div>
              );
            })
          ) : (
            <p className="px-2 py-1 text-xs text-content-faint">{t("navigation.noChannels")}</p>
          )}
        </NavSection>

        {conversationsEnabled && (
          <NavSection
            title={t("navigation.conversations")}
            collapsed={collapsed.includes("inbox")}
            onToggle={() => toggleSection("inbox")}
            onContextMenu={(event) =>
              openContextMenu(event, buildConversationsSectionContextMenu())
            }
          >
            {filters.map((item) => {
              const active =
                inboxActive && filtersState.filter === item.value && !filtersState.folderId;
              if (collapsed.includes("inbox") && !active) return null;
              return (
                <NavButton
                  key={item.value}
                  icon={<Icon name={item.icon} size={15} />}
                  label={t(item.labelKey)}
                  active={active}
                  onClick={() => void chooseFilter(item.value)}
                />
              );
            })}
          </NavSection>
        )}

        {conversationsEnabled && foldersEnabled && (
          <NavSection
            title={t("navigation.folders")}
            collapsed={collapsed.includes("folders")}
            onToggle={() => toggleSection("folders")}
            onContextMenu={(event) => openContextMenu(event, buildFoldersSectionContextMenu())}
          >
            {folders.length ? (
              folders.map((folder) => {
                const active = inboxActive && filtersState.folderId === folder.id;
                if (collapsed.includes("folders") && !active) return null;
                return (
                  <NavButton
                    key={folder.id}
                    icon={<Icon name="folder" size={15} />}
                    label={folder.name}
                    count={folder.conversationCount}
                    active={active}
                    onClick={() => void chooseFilter("all", folder.id)}
                  />
                );
              })
            ) : collapsed.includes("folders") ? null : (
              <p className="px-2 py-1 text-xs text-content-faint">{t("navigation.noFolders")}</p>
            )}
          </NavSection>
        )}
      </nav>

      <CreateChannelModal open={createChannelOpen} onClose={() => setCreateChannelOpen(false)} />
    </aside>
  );
}

function NavSection({
  title,
  action,
  collapsed,
  onToggle,
  onContextMenu,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  collapsed: boolean;
  onToggle: () => void;
  onContextMenu?: (event: React.MouseEvent) => void;
  children: React.ReactNode;
}) {
  return (
    <section className="group/section mt-4 first:mt-2" onContextMenu={onContextMenu}>
      <div className="mb-0.5 flex h-6 items-center justify-between pl-1 pr-1.5">
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={onToggle}
          className="flex min-w-0 items-center gap-1 rounded text-[11px] font-semibold uppercase tracking-[0.08em] text-content-faint hover:text-content-muted"
        >
          <Icon
            name="chevron"
            size={11}
            className={cn("shrink-0 transition-transform", !collapsed && "rotate-90")}
          />
          <span className="truncate">{title}</span>
        </button>
        {action}
      </div>
      <div className="space-y-px">{children}</div>
    </section>
  );
}

function NavButton({
  icon,
  label,
  active,
  count,
  importantCount,
  hasUnread,
  onClick,
  onAuxClick,
  onContextMenu,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  count?: number;
  importantCount?: number;
  hasUnread?: boolean;
  onClick: (event: React.MouseEvent) => void;
  onAuxClick?: (event: React.MouseEvent) => void;
  onContextMenu?: (event: React.MouseEvent) => void;
}) {
  const mentionLabel = formatImportantBadgeCount(importantCount ?? 0);
  const emphasized = hasUnread || Boolean(mentionLabel);
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onMouseDown={(event) => {
        if (event.button === 1) event.preventDefault();
      }}
      onClick={onClick}
      onAuxClick={onAuxClick}
      onContextMenu={onContextMenu}
      className={cn(
        "relative flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13.5px] transition-colors",
        active
          ? "bg-bg-hover font-medium text-content"
          : emphasized
            ? "font-semibold text-content hover:bg-bg-hover/70"
            : "text-content-muted hover:bg-bg-hover/70 hover:text-content",
      )}
    >
      {emphasized && !active && (
        <span aria-hidden className="absolute -left-2 h-2 w-1 rounded-r-full bg-content" />
      )}
      <span className={cn("flex shrink-0", active ? "text-content" : "text-content-faint")}>
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {mentionLabel ? (
        <span className="min-w-[18px] rounded-full bg-danger px-1.5 text-center text-[11px] font-bold leading-[18px] text-white">
          {mentionLabel}
        </span>
      ) : count !== undefined ? (
        <span className="text-[11px] tabular-nums text-content-faint">{count}</span>
      ) : null}
    </button>
  );
}
