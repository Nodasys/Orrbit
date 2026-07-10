import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ConversationFilter } from "@orrbit/shared";
import { useChatStore } from "../../store/chat.js";
import { useConversationStore } from "../../store/conversations.js";
import { useUiStore } from "../../store/ui.js";
import { cn } from "../../lib/cn.js";
import { fieldClass } from "../../lib/fieldStyles.js";
import { Icon, type IconName } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";
import { UserStatusMenu } from "../presence/UserStatusMenu.js";
import { CreateChannelModal } from "../modals/CreateChannelModal.js";
import { openContextMenu } from "../context-menu/ContextMenu.js";
import { buildChannelContextMenu, buildWorkspaceContextMenu } from "../../lib/contextMenus.js";

const filters: Array<{ value: ConversationFilter; labelKey: string; icon: IconName }> = [
  { value: "all", labelKey: "navigation.allConversations", icon: "message" },
  { value: "mentions", labelKey: "navigation.mentions", icon: "at" },
  { value: "participating", labelKey: "navigation.participating", icon: "team" },
  { value: "unattended", labelKey: "navigation.unattended", icon: "activity" },
  { value: "unassigned", labelKey: "navigation.unassigned", icon: "user" },
];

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
  const setSearch = useConversationStore((state) => state.setSearch);
  const search = useConversationStore((state) => state.search);
  const [createOpen, setCreateOpen] = useState(false);
  const createChannelOpen = useUiStore((state) => state.createChannelOpen);
  const setCreateChannelOpen = useUiStore((state) => state.setCreateChannelOpen);

  const workspace = workspaces.find((item) => item.id === workspaceId);
  const conversationsEnabled = workspace?.conversationsEnabled ?? true;
  const foldersEnabled = workspace?.foldersEnabled ?? true;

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

  const chooseFilter = async (filter: ConversationFilter, folderId?: string) => {
    await setFilters({ filter, folderId });
  };

  const chooseChannel = async (channelId: string) => {
    await selectChannel(channelId);
    selectUiChannel(channelId);
  };

  return (
    <aside className="flex h-full w-[214px] shrink-0 flex-col border-r border-border bg-bg-raised">
      <div
        className="app-drag flex h-11 shrink-0 items-center border-b border-border px-3"
        onContextMenu={(event) => openContextMenu(event, buildWorkspaceContextMenu())}
      >
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-content">{workspace?.name ?? "Orrbit"}</p>
          <p className="text-[10px] uppercase tracking-[0.16em] text-content-faint">{t("navigation.operationsDesk")}</p>
        </div>
      </div>

      {conversationsEnabled && (
        <div className="px-2 pb-1 pt-2">
          <label className="relative block">
            <Icon name="search" size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-content-faint" />
            <input
              value={search}
              onChange={(event) => void setSearch(event.target.value)}
              placeholder={t("navigation.searchPlaceholder")}
              className={cn(fieldClass, "h-7 bg-bg pl-7 pr-2 text-xs outline-none")}
            />
          </label>
        </div>
      )}

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {conversationsEnabled && (
          <>
            <NavButton
              icon="inbox"
              label={t("navigation.myInbox")}
              active={filtersState.filter === "mine"}
              onClick={() => void chooseFilter("mine")}
            />

            <NavSection title={t("navigation.conversations")}>
              {filters.map((item) => (
                <NavButton
                  key={item.value}
                  icon={item.icon}
                  label={t(item.labelKey)}
                  active={filtersState.filter === item.value && !filtersState.folderId}
                  onClick={() => void chooseFilter(item.value)}
                />
              ))}
            </NavSection>
          </>
        )}

        {conversationsEnabled && foldersEnabled && (
          <NavSection title={t("navigation.folders")}>
            {folders.length ? (
              folders.map((folder) => (
                <NavButton
                  key={folder.id}
                  icon="folder"
                  label={folder.name}
                  count={folder.conversationCount}
                  active={filtersState.folderId === folder.id}
                  onClick={() => void chooseFilter("all", folder.id)}
                />
              ))
            ) : (
              <p className="px-2 py-1 text-[11px] text-content-faint">{t("navigation.noFolders")}</p>
            )}
          </NavSection>
        )}

        <NavSection
          title={t("navigation.channels")}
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
            <div className="flex justify-center py-3"><Spinner className="h-4 w-4" /></div>
          ) : channels.length ? (
            channels.map((channel) => (
              <NavButton
                key={channel.id}
                icon={channel.type === "private" ? "lock" : "hash"}
                label={channel.name}
                active={activeSelection?.kind === "channel" && activeSelection.id === channel.id}
                onClick={() => void chooseChannel(channel.id)}
                onContextMenu={(event) => openContextMenu(event, buildChannelContextMenu(channel))}
              />
            ))
          ) : (
            <p className="px-2 py-1 text-[11px] text-content-faint">{t("navigation.noChannels")}</p>
          )}
        </NavSection>
      </nav>

      <UserStatusMenu />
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
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-4">
      <div className="mb-1 flex h-5 items-center justify-between px-2">
        <h2 className="text-[10px] font-bold uppercase tracking-[0.14em] text-content-faint">{title}</h2>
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
  onClick,
  onContextMenu,
}: {
  icon: IconName;
  label: string;
  active: boolean;
  count?: number;
  onClick: () => void;
  onContextMenu?: (event: React.MouseEvent) => void;
}) {
  return (
    <button
      onClick={onClick}
      onContextMenu={onContextMenu}
      className={cn(
        "flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs transition-colors",
        active
          ? "bg-brand-muted text-content"
          : "text-content-muted hover:bg-bg-hover hover:text-content",
      )}
    >
      <Icon name={icon} size={13} className={active ? "text-brand" : "text-content-faint"} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && <span className="text-[10px] text-content-faint">{count}</span>}
    </button>
  );
}
