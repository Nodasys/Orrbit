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
import { fieldClass } from "../../lib/fieldStyles.js";
import { useChatStore } from "../../store/chat.js";
import { useConversationStore } from "../../store/conversations.js";
import { useDmStore } from "../../store/dm.js";
import { useNotificationStore } from "../../store/notifications.js";
import { useSettingsStore } from "../../store/settings.js";
import { runWithNewTab } from "../../store/tabs.js";
import { useUiStore } from "../../store/ui.js";
import { useVoiceStore } from "../../store/voice.js";
import { openContextMenu } from "../context-menu/ContextMenu.js";
import { CreateChannelModal } from "../modals/CreateChannelModal.js";
import { UserStatusMenu } from "../presence/UserStatusMenu.js";
import { Icon, type IconName } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";
import { VoiceChannelParticipants } from "../voice/VoiceChannelParticipants.js";

const filters: Array<{ value: ConversationFilter; labelKey: string; icon: IconName }> = [
  { value: "all", labelKey: "navigation.allConversations", icon: "message" },
  { value: "mentions", labelKey: "navigation.mentions", icon: "at" },
  { value: "participating", labelKey: "navigation.participating", icon: "team" },
  { value: "unattended", labelKey: "navigation.unattended", icon: "activity" },
  { value: "unassigned", labelKey: "navigation.unassigned", icon: "user" },
];

function matchesQuery(value: string, query: string): boolean {
  return value.toLowerCase().includes(query.toLowerCase());
}

export function NavigationSidebar() {
  const { t } = useTranslation();
  const workspaces = useChatStore((state) => state.workspaces);
  const workspaceId = useChatStore((state) => state.activeWorkspaceId);
  const channels = useChatStore((state) => state.channels);
  const loadingChannels = useChatStore((state) => state.loadingChannels);
  const selectChannel = useChatStore((state) => state.selectChannel);
  const activeSelection = useUiStore((state) => state.activeSelection);
  const activeView = useUiStore((state) => state.activeView);
  const selectUiChannel = useUiStore((state) => state.selectChannel);
  const selectDm = useUiStore((state) => state.selectDm);
  const setFilters = useConversationStore((state) => state.setFilters);
  const filtersState = useConversationStore((state) => state.filters);
  const conversations = useConversationStore((state) => state.conversations);
  const channelBadges = useNotificationStore((state) => state.summary.channels);
  const dmBadges = useNotificationStore((state) => state.summary.dmConversations);
  const loadDmConversations = useDmStore((state) => state.loadConversations);
  const dmUnread = Object.values(dmBadges).reduce(
    (sum, badge) =>
      sum + (badge.importantCount > 0 ? badge.importantCount : badge.hasUnread ? 1 : 0),
    0,
  );
  const [navQuery, setNavQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const createChannelOpen = useUiStore((state) => state.createChannelOpen);
  const setCreateChannelOpen = useUiStore((state) => state.setCreateChannelOpen);
  const voiceChannelId = useVoiceStore((state) =>
    state.session.state !== "disconnected" ? state.session.channelId : null,
  );

  const workspace = workspaces.find((item) => item.id === workspaceId);
  const conversationsEnabled = workspace?.conversationsEnabled ?? true;
  const foldersEnabled = workspace?.foldersEnabled ?? true;
  const normalizedQuery = navQuery.trim();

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

  const filteredChannels = useMemo(() => {
    if (!normalizedQuery) return channels;
    return channels.filter(
      (channel) =>
        matchesQuery(channel.name, normalizedQuery) ||
        matchesQuery(channel.topic ?? "", normalizedQuery),
    );
  }, [channels, normalizedQuery]);

  const filteredFolders = useMemo(() => {
    if (!normalizedQuery) return folders;
    return folders.filter((folder) => matchesQuery(folder.name, normalizedQuery));
  }, [folders, normalizedQuery]);

  const filteredFilters = useMemo(() => {
    if (!normalizedQuery) return filters;
    return filters.filter((item) => matchesQuery(t(item.labelKey), normalizedQuery));
  }, [normalizedQuery, t]);

  const chooseFilter = async (filter: ConversationFilter, folderId?: string) => {
    useUiStore.setState({ activeView: "workspace" });
    await setFilters({ filter, folderId });
  };

  const chooseChannel = async (channelId: string) => {
    useUiStore.setState({ activeView: "workspace" });
    await selectChannel(channelId);
    selectUiChannel(channelId);
  };

  const openMessages = () => {
    selectDm(useDmStore.getState().activeConversationId);
    void loadDmConversations();
  };

  return (
    <aside className="ops-desk flex h-full w-[214px] shrink-0 flex-col border-r border-border bg-bg-sidebar">
      <div
        className="app-drag flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3"
        onContextMenu={(event) => openContextMenu(event, buildWorkspaceContextMenu())}
      >
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-content">
            {workspace?.name ?? "Orrbit"}
          </p>
          <p className="text-[10px] uppercase tracking-[0.16em] text-content-faint">
            {t("navigation.operationsDesk")}
          </p>
        </div>
        <button
          type="button"
          title={t("layout.hideOperationsDesk")}
          aria-label={t("layout.hideOperationsDesk")}
          onClick={() =>
            void useSettingsStore.getState().updateMachine({ operationsDeskCollapsed: true })
          }
          className="app-no-drag shrink-0 rounded-md border border-border p-1.5 text-content-faint hover:bg-bg-hover hover:text-content"
        >
          <Icon name="chevron" size={13} className="rotate-180" />
        </button>
      </div>

      <div className="px-2 pb-1 pt-2">
        <label className="relative block">
          <Icon
            name="search"
            size={13}
            className="absolute left-2 top-1/2 -translate-y-1/2 text-content-faint"
          />
          <input
            value={navQuery}
            onChange={(event) => setNavQuery(event.target.value)}
            placeholder={t("navigation.searchPlaceholder")}
            className={cn(fieldClass, "app-no-drag h-7 bg-bg pl-7 pr-7 text-xs outline-none")}
          />
          {navQuery && (
            <button
              type="button"
              aria-label={t("search.clear")}
              onClick={() => setNavQuery("")}
              className="app-no-drag absolute right-2 top-1/2 -translate-y-1/2 text-xs text-content-faint hover:text-content"
            >
              ×
            </button>
          )}
        </label>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <NavButton
          icon="message"
          label={t("navigation.messages")}
          active={activeView === "dm" || activeSelection?.kind === "dm"}
          importantCount={dmUnread > 0 ? dmUnread : undefined}
          hasUnread={dmUnread > 0}
          onClick={(event) => void runWithNewTab(event, openMessages)}
          onAuxClick={(event) => {
            if (event.button === 1) void runWithNewTab(event, openMessages);
          }}
        />

        {conversationsEnabled && (
          <>
            <NavButton
              icon="inbox"
              label={t("navigation.myInbox")}
              active={activeView !== "dm" && filtersState.filter === "mine"}
              onClick={() => void chooseFilter("mine")}
            />

            {filteredFilters.length > 0 && (
              <NavSection
                title={t("navigation.conversations")}
                onContextMenu={(event) =>
                  openContextMenu(event, buildConversationsSectionContextMenu())
                }
              >
                {filteredFilters.map((item) => (
                  <NavButton
                    key={item.value}
                    icon={item.icon}
                    label={t(item.labelKey)}
                    active={filtersState.filter === item.value && !filtersState.folderId}
                    onClick={() => void chooseFilter(item.value)}
                  />
                ))}
              </NavSection>
            )}
          </>
        )}

        {conversationsEnabled && foldersEnabled && (
          <NavSection
            title={t("navigation.folders")}
            onContextMenu={(event) => openContextMenu(event, buildFoldersSectionContextMenu())}
          >
            {filteredFolders.length ? (
              filteredFolders.map((folder) => (
                <NavButton
                  key={folder.id}
                  icon="folder"
                  label={folder.name}
                  count={folder.conversationCount}
                  active={filtersState.folderId === folder.id}
                  onClick={() => void chooseFilter("all", folder.id)}
                />
              ))
            ) : normalizedQuery ? (
              <p className="px-2 py-1 text-[11px] text-content-faint">{t("search.noResults")}</p>
            ) : (
              <p className="px-2 py-1 text-[11px] text-content-faint">
                {t("navigation.noFolders")}
              </p>
            )}
          </NavSection>
        )}

        <NavSection
          title={t("navigation.channels")}
          onContextMenu={(event) => openContextMenu(event, buildChannelsSectionContextMenu())}
          action={
            <button
              title={t("navigation.createChannel")}
              onClick={() => setCreateChannelOpen(true)}
              className="rounded p-0.5 text-content-faint hover:bg-bg-hover hover:text-content"
            >
              <Icon name="plus" size={13} />
            </button>
          }
        >
          {loadingChannels ? (
            <div className="flex justify-center py-3">
              <Spinner className="h-4 w-4" />
            </div>
          ) : filteredChannels.length ? (
            filteredChannels.map((channel) => {
              const badge = channelBadges[channel.id];
              const isVoiceish = channel.kind === "VOICE" || channel.kind === "STAGE";
              const connectedHere = voiceChannelId === channel.id;
              return (
                <div key={channel.id}>
                  <NavButton
                    icon={
                      channel.kind === "VOICE"
                        ? "volume"
                        : channel.kind === "STAGE"
                          ? "activity"
                          : channel.type === "private"
                            ? "lock"
                            : "hash"
                    }
                    label={channel.name}
                    active={
                      (activeSelection?.kind === "channel" && activeSelection.id === channel.id) ||
                      connectedHere
                    }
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
            <p className="px-2 py-1 text-[11px] text-content-faint">
              {normalizedQuery ? t("search.noResults") : t("navigation.noChannels")}
            </p>
          )}
        </NavSection>
      </nav>

      <UserStatusMenu preferredSide="top" align="start" />
      <CreateChannelModal
        open={createOpen || createChannelOpen}
        onClose={() => {
          setCreateOpen(false);
          setCreateChannelOpen(false);
        }}
      />
    </aside>
  );
}

function NavSection({
  title,
  action,
  onContextMenu,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  onContextMenu?: (event: React.MouseEvent) => void;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-4" onContextMenu={onContextMenu}>
      <div className="mb-1 flex h-5 items-center justify-between px-2">
        <h2 className="text-[10px] font-bold uppercase tracking-[0.14em] text-content-faint">
          {title}
        </h2>
        {action}
      </div>
      <div className="space-y-0.5">{children}</div>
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
  icon: IconName;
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
  return (
    <button
      onMouseDown={(event) => {
        if (event.button === 1) event.preventDefault();
      }}
      onClick={onClick}
      onAuxClick={onAuxClick}
      onContextMenu={onContextMenu}
      className={cn(
        "flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs transition-colors",
        active
          ? "bg-selected text-selected-fg"
          : hasUnread || mentionLabel
            ? "font-medium text-content hover:bg-bg-hover"
            : "text-content-muted hover:bg-bg-hover hover:text-content",
      )}
    >
      <Icon name={icon} size={13} className={active ? "text-brand" : "text-content-faint"} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {mentionLabel ? (
        <span className="min-w-[16px] rounded-full bg-danger px-1 text-center text-[10px] font-semibold text-brand-fg">
          {mentionLabel}
        </span>
      ) : hasUnread ? (
        <span className="h-2 w-2 rounded-full bg-unread" aria-hidden />
      ) : count !== undefined ? (
        <span className="text-[10px] text-content-faint">{count}</span>
      ) : null}
    </button>
  );
}
