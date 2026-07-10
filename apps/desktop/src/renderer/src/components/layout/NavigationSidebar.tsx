import { useMemo, useState } from "react";
import type { ConversationFilter } from "@orrbit/shared";
import { useChatStore } from "../../store/chat.js";
import { useConversationStore } from "../../store/conversations.js";
import { useUiStore } from "../../store/ui.js";
import { cn } from "../../lib/cn.js";
import { Icon, type IconName } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";
import { UserStatusBar } from "../UserStatusBar.js";
import { CreateChannelModal } from "../modals/CreateChannelModal.js";

const filters: Array<{ value: ConversationFilter; label: string; icon: IconName }> = [
  { value: "all", label: "All conversations", icon: "message" },
  { value: "mentions", label: "Mentions", icon: "at" },
  { value: "participating", label: "Participating", icon: "team" },
  { value: "unattended", label: "Unattended", icon: "activity" },
  { value: "unassigned", label: "Unassigned", icon: "user" },
];

export function NavigationSidebar() {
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

  const workspace = workspaces.find((item) => item.id === workspaceId);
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
      <div className="app-drag flex h-11 shrink-0 items-center border-b border-border px-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-content">{workspace?.name ?? "Orrbit"}</p>
          <p className="text-[10px] uppercase tracking-[0.16em] text-content-faint">Operations desk</p>
        </div>
      </div>

      <div className="px-2 pb-1 pt-2">
        <label className="relative block">
          <Icon name="search" size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-content-faint" />
          <input
            value={search}
            onChange={(event) => void setSearch(event.target.value)}
            placeholder="Search"
            className="h-7 w-full rounded-md border border-border bg-bg pl-7 pr-2 text-xs text-content outline-none placeholder:text-content-faint focus:border-brand"
          />
        </label>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <NavButton
          icon="inbox"
          label="My Inbox"
          active={filtersState.filter === "mine"}
          onClick={() => void chooseFilter("mine")}
        />

        <NavSection title="Conversations">
          {filters.map((item) => (
            <NavButton
              key={item.value}
              icon={item.icon}
              label={item.label}
              active={filtersState.filter === item.value && !filtersState.folderId}
              onClick={() => void chooseFilter(item.value)}
            />
          ))}
        </NavSection>

        <NavSection title="Folders">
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
            <p className="px-2 py-1 text-[11px] text-content-faint">No folders in this view</p>
          )}
        </NavSection>

        <NavSection
          title="Channels"
          action={
            <button
              title="Create channel"
              onClick={() => setCreateOpen(true)}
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
              />
            ))
          ) : (
            <p className="px-2 py-1 text-[11px] text-content-faint">No channels yet</p>
          )}
        </NavSection>
      </nav>

      <UserStatusBar />
      <CreateChannelModal open={createOpen} onClose={() => setCreateOpen(false)} />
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
}: {
  icon: IconName;
  label: string;
  active: boolean;
  count?: number;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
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
