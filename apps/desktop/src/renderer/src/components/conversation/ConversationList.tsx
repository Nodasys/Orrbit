import type { ConversationFilter } from "@orrbit/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { useConversationStore } from "../../store/conversations.js";
import { usePanelWidth } from "../../store/panelWidths.js";
import { useSettingsStore } from "../../store/settings.js";
import { useUiStore } from "../../store/ui.js";
import { CollapsiblePanelToggle } from "../layout/CollapsiblePanelToggle.js";
import { PanelResizeHandle } from "../layout/PanelResizeHandle.js";
import { Icon } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";
import {
  ConversationFilterPanel,
  countActiveConversationFilters,
} from "./ConversationFilterPanel.js";
import { ConversationListItem } from "./ConversationListItem.js";

const FILTER_TITLES: Partial<Record<ConversationFilter, string>> = {
  mine: "navigation.myInbox",
  all: "navigation.allConversations",
  mentions: "navigation.mentions",
  participating: "navigation.participating",
  unattended: "navigation.unattended",
  unassigned: "navigation.unassigned",
};

export function ConversationList() {
  const { t } = useTranslation();
  const conversations = useConversationStore((state) => state.conversations);
  const filters = useConversationStore((state) => state.filters);
  const selectConversation = useConversationStore((state) => state.selectConversation);
  const setStatus = useConversationStore((state) => state.setStatus);
  const loadingList = useConversationStore((state) => state.loadingList);
  const loadingMore = useConversationStore((state) => state.loadingMore);
  const hasMore = useConversationStore((state) => state.hasMore);
  const loadMore = useConversationStore((state) => state.loadMore);
  const error = useConversationStore((state) => state.error);
  const search = useConversationStore((state) => state.search);
  const setSearch = useConversationStore((state) => state.setSearch);
  const activeSelection = useUiStore((state) => state.activeSelection);
  const selectUiConversation = useUiStore((state) => state.selectConversation);
  const collapsed = useUiStore((state) => state.conversationsPanelCollapsed);
  const toggleConversationsPanel = useUiStore((state) => state.toggleConversationsPanel);
  const machine = useSettingsStore((state) => state.machine);
  const reducedMotion = machine?.reducedMotion ?? false;
  const [query, setQuery] = useState(search);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const activeFilterCount = countActiveConversationFilters(filters);
  const folderName = filters.folderId
    ? conversations.find((item) => item.folder?.id === filters.folderId)?.folder?.name
    : undefined;
  const viewTitle = folderName ?? t(FILTER_TITLES[filters.filter] ?? "conversations.title");
  const hasAdvancedFilters = activeFilterCount > 0;

  useEffect(() => {
    const timer = setTimeout(() => {
      if (query !== search) void setSearch(query);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, search, setSearch]);

  const width = usePanelWidth("conversations");

  const chooseConversation = async (conversationId: string) => {
    selectUiConversation(conversationId);
    await selectConversation(conversationId);
  };

  return (
    <section
      style={collapsed ? undefined : { width }}
      className={cn(
        "relative flex h-full shrink-0 flex-col border-r border-border-subtle bg-bg-panel transition-[width] duration-200 ease-in-out",
        collapsed ? "w-0 overflow-hidden border-r-0" : "overflow-visible",
        reducedMotion && "transition-none",
      )}
      aria-hidden={collapsed}
    >
      {!collapsed && <PanelResizeHandle panel="conversations" edge="right" />}
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border-subtle pl-4 pr-2">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[15px] font-semibold text-content">{viewTitle}</h1>
        </div>
        <span className="mr-1 rounded-full bg-bg-hover px-1.5 text-[11px] font-medium tabular-nums text-content-faint">
          {conversations.length}
        </span>
        <div className="relative flex items-center">
          <button
            ref={filterButtonRef}
            type="button"
            title={t("conversations.filters")}
            aria-label={t("conversations.filters")}
            onClick={() => setFilterOpen((open) => !open)}
            className={cn(
              "relative rounded-md p-1.5 text-content-faint hover:bg-bg-hover hover:text-content",
              (filterOpen || activeFilterCount > 0) && "text-brand",
            )}
          >
            <Icon name="filter" size={16} />
            {activeFilterCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-brand px-0.5 text-[9px] font-semibold text-brand-fg">
                {activeFilterCount}
              </span>
            )}
          </button>
          <ConversationFilterPanel
            open={filterOpen}
            onClose={() => setFilterOpen(false)}
            anchorRef={filterButtonRef}
          />
          <CollapsiblePanelToggle
            collapsed={collapsed}
            onToggle={() => void toggleConversationsPanel()}
          />
        </div>
      </header>

      <div className="px-3 py-2.5">
        <label className="relative block">
          <span className="sr-only">{t("conversations.searchLabel")}</span>
          <Icon
            name="search"
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-content-faint"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("conversations.searchPlaceholder")}
            className="h-8 w-full rounded-md border border-border-subtle bg-bg pl-8 pr-2 text-[13px] text-content outline-none placeholder:text-content-faint focus:border-brand"
          />
        </label>
      </div>

      {error && conversations.length === 0 ? (
        <div className="m-3 rounded-md border border-danger/30 bg-danger/10 p-3">
          <p className="text-xs font-medium text-red-300">{t("conversations.loadError")}</p>
          <p className="mt-1 text-[11px] text-content-muted">{error}</p>
        </div>
      ) : loadingList && conversations.length === 0 ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : conversations.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-md border border-border bg-bg-raised text-content-faint">
            <Icon name="inbox" size={17} />
          </div>
          <p className="text-xs font-medium text-content">{t("conversations.emptyTitle")}</p>
          <p className="mt-1 text-[11px] leading-4 text-content-faint">
            {query
              ? t("conversations.emptySearch")
              : hasAdvancedFilters
                ? t("conversations.emptyFilters")
                : t("conversations.emptyDefault")}
          </p>
        </div>
      ) : (
        <div data-dense-list className="min-h-0 flex-1 overflow-y-auto pb-2">
          {loadingList && <div className="h-0.5 animate-pulse bg-brand" />}
          {conversations.map((conversation) => (
            <ConversationListItem
              key={conversation.id}
              conversation={conversation}
              active={
                activeSelection?.kind === "conversation" && activeSelection.id === conversation.id
              }
              onSelect={() => void chooseConversation(conversation.id)}
              onToggleResolved={() =>
                void (async () => {
                  await chooseConversation(conversation.id);
                  await setStatus(conversation.status === "resolved" ? "open" : "resolved");
                })()
              }
            />
          ))}
          {hasMore && (
            <button
              disabled={loadingMore}
              onClick={() => void loadMore()}
              className="flex h-9 w-full items-center justify-center gap-2 text-[11px] text-content-muted hover:bg-bg-hover hover:text-content disabled:opacity-60"
            >
              {loadingMore && <Spinner className="h-3.5 w-3.5" />}
              {t("common.loadMore")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
