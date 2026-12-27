import type { DmConversationListItemDTO } from "@orrbit/shared";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { groupListMessagePreview } from "../../lib/dm-group-helpers.js";
import { visibleDmPresence } from "../../lib/dm-presence.js";
import { type DmFilter, dmConversationTitle, useDmStore } from "../../store/dm.js";
import { usePanelWidth } from "../../store/panelWidths.js";
import { useDisplayPresence } from "../../store/presence.js";
import { runWithNewTab } from "../../store/tabs.js";
import { PanelResizeHandle } from "../layout/PanelResizeHandle.js";
import { Avatar } from "../ui/Avatar.js";
import { Icon } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";
import { GroupCompositeAvatar } from "./GroupCompositeAvatar.js";

const filters: Array<{ value: DmFilter; labelKey: string }> = [
  { value: "all", labelKey: "dm.filterAll" },
  { value: "unread", labelKey: "dm.filterUnread" },
  { value: "requests", labelKey: "dm.filterRequests" },
  { value: "groups", labelKey: "dm.filterGroups" },
  { value: "archived", labelKey: "dm.filterArchived" },
];

function formatRelative(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function ListRow({
  conversation,
  active,
  onSelect,
}: {
  conversation: DmConversationListItemDTO;
  active: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const title = dmConversationTitle(conversation);
  const liveStatus = useDisplayPresence(
    conversation.type === "DIRECT" ? conversation.peer?.id : null,
    visibleDmPresence(conversation.peer?.presenceStatus ?? null) ?? "offline",
  );
  const muted =
    conversation.mutedUntil != null && new Date(conversation.mutedUntil).getTime() > Date.now();
  const preview = groupListMessagePreview(conversation, t);

  return (
    <button
      type="button"
      onMouseDown={(event) => {
        if (event.button === 1) event.preventDefault();
      }}
      onClick={(event) => void runWithNewTab(event, onSelect)}
      onAuxClick={(event) => {
        if (event.button === 1) void runWithNewTab(event, onSelect);
      }}
      className={cn(
        "relative mx-2 flex w-[calc(100%-1rem)] items-center gap-2.5 rounded-lg px-2 py-2 text-left outline-none transition-colors focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-brand",
        active ? "bg-brand/[0.12]" : "hover:bg-bg-hover",
      )}
    >
      {conversation.type === "GROUP" ? (
        <GroupCompositeAvatar
          name={title}
          iconUrl={conversation.iconUrl}
          memberPreviews={conversation.memberPreviews}
          size={36}
        />
      ) : (
        <Avatar
          name={title}
          avatarUrl={conversation.peer?.avatarUrl ?? conversation.iconUrl}
          size={36}
          status={liveStatus}
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-[13.5px] text-content",
              conversation.unreadCount > 0 ? "font-semibold" : "font-medium",
            )}
          >
            {title}
          </span>
          {muted && <Icon name="bell" size={11} className="shrink-0 text-content-faint" />}
          <time className="shrink-0 text-[11px] tabular-nums text-content-faint">
            {formatRelative(conversation.lastMessageAt)}
          </time>
        </div>
        <div className="mt-0.5 flex items-center gap-2">
          <p
            className={cn(
              "min-w-0 flex-1 truncate text-xs",
              conversation.draftPreview
                ? "italic text-brand"
                : conversation.unreadCount > 0
                  ? "font-medium text-content"
                  : "text-content-muted",
            )}
          >
            {preview}
          </p>
          {conversation.unreadCount > 0 && (
            <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-brand-fg">
              {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

export function DmConversationList({
  onAddContact,
  onCreateGroup,
  addContactButtonRef,
}: {
  onAddContact: () => void;
  onCreateGroup: () => void;
  addContactButtonRef: RefObject<HTMLButtonElement>;
}) {
  const { t } = useTranslation();
  const conversations = useDmStore((s) => s.conversations);
  const filter = useDmStore((s) => s.filter);
  const setFilter = useDmStore((s) => s.setFilter);
  const activeConversationId = useDmStore((s) => s.activeConversationId);
  const openConversation = useDmStore((s) => s.openConversation);
  const loading = useDmStore((s) => s.loadingConversations);
  const error = useDmStore((s) => s.error);

  const width = usePanelWidth("dmList");

  return (
    <section
      style={{ width }}
      className="relative flex h-full shrink-0 flex-col border-r border-border-subtle bg-bg-raised"
    >
      <PanelResizeHandle panel="dmList" edge="right" />
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border-subtle pl-4 pr-2">
        <h1 className="text-[15px] font-semibold text-content">{t("dm.title")}</h1>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onCreateGroup}
            aria-label={t("dm.group.create.title")}
            title={t("dm.group.create.title")}
            className="flex h-7 w-7 items-center justify-center rounded-md text-content-muted hover:bg-bg-hover hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
          >
            <Icon name="team" size={15} />
          </button>
          <button
            ref={addContactButtonRef}
            type="button"
            onClick={onAddContact}
            aria-label={t("dm.userSearch.addContact")}
            title={t("dm.userSearch.addContact")}
            className="flex h-7 w-7 items-center justify-center rounded-md text-content-muted hover:bg-bg-hover hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
          >
            <Icon name="plus" size={15} />
          </button>
        </div>
      </header>

      <div
        className="scrollbar-none flex shrink-0 items-center gap-0.5 overflow-x-auto py-2.5 pl-2.5 pr-6 [mask-image:linear-gradient(to_right,#000_calc(100%-28px),transparent)]"
        onWheel={(event) => {
          // A plain mouse wheel scrolls the chip row sideways so every filter stays reachable.
          if (event.deltaY !== 0 && event.deltaX === 0)
            event.currentTarget.scrollLeft += event.deltaY;
        }}
      >
        {filters.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={filter === item.value}
            onClick={() => void setFilter(item.value)}
            className={cn(
              "h-7 shrink-0 rounded-full px-2.5 text-xs font-medium transition-colors duration-150",
              filter === item.value
                ? "bg-brand/15 text-brand"
                : "text-content-muted hover:bg-bg-hover hover:text-content",
            )}
          >
            {t(item.labelKey)}
          </button>
        ))}
      </div>

      <div data-dense-list className="min-h-0 flex-1 space-y-px overflow-y-auto pb-2">
        {loading && conversations.length === 0 ? (
          <div className="flex justify-center py-8">
            <Spinner className="h-4 w-4" />
          </div>
        ) : conversations.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-10 text-center">
            <p className="text-sm text-content-faint">{error ?? t("dm.emptyList")}</p>
            {!error && (
              <button
                type="button"
                onClick={onAddContact}
                className="mt-3 rounded-md bg-brand px-3 py-1.5 text-xs font-semibold text-brand-fg hover:bg-brand-hover"
              >
                {t("home.newMessage")}
              </button>
            )}
          </div>
        ) : (
          conversations.map((conversation) => (
            <ListRow
              key={conversation.id}
              conversation={conversation}
              active={activeConversationId === conversation.id}
              onSelect={() => void openConversation(conversation.id)}
            />
          ))
        )}
      </div>
    </section>
  );
}
