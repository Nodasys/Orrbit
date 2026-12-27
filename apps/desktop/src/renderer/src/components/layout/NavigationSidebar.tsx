import { type ConversationFilter, formatImportantBadgeCount } from "@orrbit/shared";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn, colorFromString, initials } from "../../lib/cn.js";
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
import { usePanelWidth } from "../../store/panelWidths.js";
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
import { PanelResizeHandle } from "./PanelResizeHandle.js";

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

  const width = usePanelWidth("navigation");

  const chooseChannel = async (channelId: string) => {
    useUiStore.setState({ activeView: "workspace" });
    await selectChannel(channelId);
    selectUiChannel(channelId);
  };

  return (
    <aside
      style={{ width }}
      className="ops-desk relative flex h-full shrink-0 flex-col border-r border-border-subtle bg-bg-raised"
    >
      <PanelResizeHandle panel="navigation" edge="right" />
      <div className="flex h-12 shrink-0 items-center gap-1 border-b border-border-subtle px-2">
        <button
          type="button"
          aria-haspopup="menu"
          onClick={(event) => openDropdownMenu(event.currentTarget, buildWorkspaceContextMenu())}
          onContextMenu={(event) => openContextMenu(event, buildWorkspaceContextMenu())}
          className="group flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-bg-hover"
        >
          {workspace && (
            <span
              className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-md text-[10px] font-bold text-white"
              style={
                workspace.iconUrl ? undefined : { backgroundColor: colorFromString(workspace.name) }
              }
            >
              {workspace.iconUrl ? (
                <img src={workspace.iconUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                initials(workspace.name)
              )}
            </span>
          )}
          <span className="truncate text-[14.5px] font-semibold text-content">
            {workspace?.name ?? "Orrbit"}
          </span>
          <Icon
            name="chevron"
            size={13}
            className="shrink-0 rotate-90 text-content-faint transition-colors group-hover:text-content"
          />
        </button>
        <button
          type="button"
          title={t("layout.hideOperationsDesk")}
          aria-label={t("layout.hideOperationsDesk")}
          onClick={() => void useUiStore.getState().setOperationsDeskCollapsed(true)}
          className="shrink-0 rounded-lg p-1.5 text-content-faint transition-colors hover:bg-bg-hover hover:text-content"
        >
          <Icon name="sidebar" size={16} />
        </button>
      </div>

      <div className="px-2.5 pb-1 pt-2.5">
        <WorkspaceSearchButton />
      </div>

      <nav data-dense-list className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 pt-1">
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
              className="rounded-md p-1 text-content-faint opacity-0 transition-opacity hover:bg-bg-hover hover:text-content focus-visible:opacity-100 group-hover/section:opacity-100"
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
              const visible =
                !collapsed.includes("channels") ||
                active ||
                Boolean(badge?.hasUnread) ||
                Boolean(badge?.importantCount);
              return (
                <Reveal key={channel.id} show={visible}>
                  <NavButton
                    icon={<ChannelIcon kind={channel.kind} type={channel.type} size={16} />}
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
                </Reveal>
              );
            })
          ) : (
            <p className="px-2 py-1 text-[12px] text-content-faint">{t("navigation.noChannels")}</p>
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
              return (
                <Reveal key={item.value} show={!collapsed.includes("inbox") || active}>
                  <NavButton
                    icon={<Icon name={item.icon} size={15} />}
                    label={t(item.labelKey)}
                    active={active}
                    onClick={() => void chooseFilter(item.value)}
                  />
                </Reveal>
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
                return (
                  <Reveal key={folder.id} show={!collapsed.includes("folders") || active}>
                    <NavButton
                      icon={<Icon name="folder" size={15} />}
                      label={folder.name}
                      count={folder.conversationCount}
                      active={active}
                      onClick={() => void chooseFilter("all", folder.id)}
                    />
                  </Reveal>
                );
              })
            ) : collapsed.includes("folders") ? null : (
              <p className="px-2 py-1 text-[12px] text-content-faint">
                {t("navigation.noFolders")}
              </p>
            )}
          </NavSection>
        )}
      </nav>

      <CreateChannelModal open={createChannelOpen} onClose={() => setCreateChannelOpen(false)} />
    </aside>
  );
}

/** Animates an item in and out of a collapsed section instead of popping it. */
function Reveal({ show, children }: { show: boolean; children: React.ReactNode }) {
  return (
    <div
      aria-hidden={!show}
      className={cn(
        "grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out",
        show ? "visible grid-rows-[1fr] opacity-100" : "invisible grid-rows-[0fr] opacity-0",
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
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
    <section className="group/section mt-5 first:mt-1" onContextMenu={onContextMenu}>
      <div className="mb-1 flex h-6 items-center justify-between pl-2 pr-1">
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={onToggle}
          className="flex min-w-0 items-center gap-1 rounded text-[12px] font-semibold text-content-faint transition-colors hover:text-content-muted"
        >
          <span className="truncate">{title}</span>
          <Icon
            name="chevron"
            size={11}
            className={cn(
              "shrink-0 transition-[transform,opacity] duration-200",
              !collapsed && "rotate-90",
              collapsed ? "opacity-100" : "opacity-0 group-hover/section:opacity-100",
            )}
          />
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
        "group/item relative flex h-[30px] w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13.5px]",
        "transition-[background-color,color] duration-150 active:scale-[0.99]",
        active
          ? "bg-brand/[0.12] font-medium text-content"
          : emphasized
            ? "font-semibold text-content hover:bg-bg-hover"
            : "text-content-muted hover:bg-bg-hover hover:text-content",
      )}
    >
      <span
        className={cn(
          "flex shrink-0 transition-colors",
          active ? "text-brand" : "text-content-faint group-hover/item:text-content-muted",
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {mentionLabel ? (
        <span className="min-w-[18px] animate-pop-in rounded-full bg-danger px-1.5 text-center text-[10.5px] font-bold leading-[18px] text-white">
          {mentionLabel}
        </span>
      ) : hasUnread && !active ? (
        <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-content" />
      ) : count !== undefined ? (
        <span
          className={cn(
            "rounded-md px-1.5 text-[11px] tabular-nums leading-[18px]",
            active ? "bg-brand/15 text-brand" : "text-content-faint",
          )}
        >
          {count}
        </span>
      ) : null}
    </button>
  );
}
