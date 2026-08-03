import type { ConversationFilter } from "@orrbit/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { useConversationStore } from "../../store/conversations.js";
import { useSettingsStore } from "../../store/settings.js";
import { useUiStore } from "../../store/ui.js";
import { CollapsiblePanelToggle } from "../layout/CollapsiblePanelToggle.js";
import { Icon } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";
import {
  ConversationFilterPanel,
  countActiveConversationFilters,
} from "./ConversationFilterPanel.js";
import { ConversationListItem } from "./ConversationListItem.js";

const tabs: Array<{ value: ConversationFilter; labelKey: string }> = [
  { value: "mine", labelKey: "conversations.tabMine" },
  { value: "unassigned", labelKey: "conversations.tabUnassigned" },
  { value: "all", labelKey: "conversations.tabAll" },
];

export function ConversationList() {
  const { t } = useTranslation();
  const conversations = useConversationStore((state) => state.conversations);
  const filters = useConversationStore((state) => state.filters);
  const setFilters = useConversationStore((state) => state.setFilters);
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
  const hasAdvancedFilters = activeFilterCount > 0;

  useEffect(() => {
    const timer = setTimeout(() => {
      if (query !== search) void setSearch(query);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, search, setSearch]);

  const chooseConversation = async (conversationId: string) => {
    selectUiConversation(conversationId);
    await selectConversation(conversationId);
  };

  return (
    <section
      className={cn(
        "flex h-full shrink-0 flex-col overflow-hidden border-r border-border bg-bg transition-[width] duration-200 ease-in-out",
        collapsed ? "w-0 border-r-0" : "w-[284px]",
        reducedMotion && "transition-none",
      )}
      aria-hidden={collapsed}
    >
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-border px-3">
        <div>
          <h1 className="text-xs font-semibold text-content">{t("conversations.title")}</h1>
          <p className="text-[10px] text-content-faint">
            {t("conversations.inView", { count: conversations.length })}
          </p>
        </div>
        <div className="relative flex items-center gap-1">
          <CollapsiblePanelToggle
            collapsed={collapsed}
            onToggle={() => void toggleConversationsPanel()}
          />
          <button
            ref={filterButtonRef}
            type="button"
            title={t("conversations.filters")}
            onClick={() => setFilterOpen((open) => !open)}
            className={cn(
              "relative rounded-md border border-border p-1.5 text-content-faint hover:bg-bg-hover hover:text-content",
              filterOpen && "border-brand text-content",
            )}
          >
            <Icon name="filter" size={13} />
            {activeFilterCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-brand px-0.5 text-[9px] font-semibold text-brand-fg">
                {activeFilterCount}
              </span>
            )}
          </button>
          <ConversationFilterPanel
            open={filterOpen}
            onClose={() => setFilterOpen(false)}
            anchorRef={filterButtonRef}
          />
        </div>
      </header>

      <div className="border-b border-border p-2">
        <label className="relative block">
          <span className="sr-only">{t("conversations.searchLabel")}</span>
          <Icon
            name="search"
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-content-faint"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("conversations.searchPlaceholder")}
            className="h-8 w-full rounded-md border border-border bg-bg-raised pl-8 pr-2 text-[11px] text-content outline-none placeholder:text-content-faint focus:border-brand"
          />
        </label>
      </div>

      <div className="flex h-9 shrink-0 items-end gap-3 border-b border-border px-3">
        {tabs.map((tab) => (
          <button
            key={tab.value}
            onClick={() => void setFilters({ filter: tab.value, folderId: undefined })}
            className={cn(
              "h-9 border-b-2 px-0.5 text-[11px] font-medium transition-colors",
              filters.filter === tab.value && !filters.folderId
                ? "border-brand text-content"
                : "border-transparent text-content-faint hover:text-content-muted",
            )}
          >
            {t(tab.labelKey)}
          </button>
        ))}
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
        <div className="min-h-0 flex-1 overflow-y-auto">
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
