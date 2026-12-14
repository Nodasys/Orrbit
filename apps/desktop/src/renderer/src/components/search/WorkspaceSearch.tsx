import type { WorkspaceSearchHitDTO } from "@orrbit/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { pushDismissHandler } from "../../commands/dismiss.js";
import { useShortcutLabel } from "../../commands/search.js";
import { api } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { fieldClass } from "../../lib/fieldStyles.js";
import { useChatStore } from "../../store/chat.js";
import { useConversationStore } from "../../store/conversations.js";
import { useUiStore } from "../../store/ui.js";
import { Icon } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";

const RECENT_KEY = "orrbit:recent-searches";

function loadRecent(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

function saveRecent(query: string) {
  const trimmed = query.trim();
  if (!trimmed) return;
  const next = [trimmed, ...loadRecent().filter((item) => item !== trimmed)].slice(0, 8);
  localStorage.setItem(RECENT_KEY, JSON.stringify(next));
}

export function GlobalSearchBar() {
  const { t } = useTranslation();
  const workspace = useChatStore((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId));
  const workspaceId = workspace?.id ?? null;
  const selectChannel = useChatStore((s) => s.selectChannel);
  const selectUiChannel = useUiStore((s) => s.selectChannel);
  const selectConversation = useConversationStore((s) => s.selectConversation);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<WorkspaceSearchHitDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const paletteShortcut = useShortcutLabel("app.openCommandPalette");

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    return pushDismissHandler(() => {
      setOpen(false);
      return true;
    });
  }, [open]);

  useEffect(() => {
    if (!open || !workspaceId || query.trim().length < 2) {
      setHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      setLoading(true);
      void api
        .searchWorkspace(workspaceId, { q: query.trim(), limit: 20 })
        .then((result) => setHits(result.hits))
        .catch(() => setHits([]))
        .finally(() => setLoading(false));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [open, workspaceId, query]);

  const grouped = useMemo(() => {
    const groups = new Map<string, WorkspaceSearchHitDTO[]>();
    for (const hit of hits) {
      const key = hit.type;
      const list = groups.get(key) ?? [];
      list.push(hit);
      groups.set(key, list);
    }
    return groups;
  }, [hits]);

  const flatHits = hits;

  const openHit = async (hit: WorkspaceSearchHitDTO) => {
    saveRecent(query);
    setRecent(loadRecent());
    setOpen(false);
    if (hit.type === "channel" && hit.channelId) {
      await selectChannel(hit.channelId);
      selectUiChannel(hit.channelId);
      return;
    }
    if (hit.type === "conversation" && hit.conversationId) {
      await selectConversation(hit.conversationId);
      return;
    }
    if ((hit.type === "message" || hit.type === "link") && hit.channelId) {
      await selectChannel(hit.channelId);
      selectUiChannel(hit.channelId);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, Math.max(flatHits.length - 1, 0)));
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    }
    if (event.key === "Enter" && flatHits[activeIndex]) {
      event.preventDefault();
      void openHit(flatHits[activeIndex]!);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={
          paletteShortcut
            ? `${t("search.placeholder")} · ${paletteShortcut}`
            : t("search.placeholder")
        }
        className={cn(
          fieldClass,
          "app-no-drag flex h-8 w-full max-w-md items-center gap-2 bg-bg-raised px-3 text-left text-xs text-content-faint",
        )}
      >
        <Icon name="search" size={13} />
        <span className="truncate">
          {workspace
            ? t("search.placeholderNamed", { workspace: workspace.name })
            : t("search.placeholder")}
        </span>
        {paletteShortcut && (
          <kbd className="ml-auto shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] text-content-faint">
            {paletteShortcut}
          </kbd>
        )}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[70] flex items-start justify-center bg-overlay/50 p-6 pt-16"
          onMouseDown={() => setOpen(false)}
        >
          <div
            className="w-full max-w-2xl overflow-hidden rounded-lg border border-border bg-bg shadow-2xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="border-b border-border p-3">
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={onKeyDown}
                placeholder={t("search.placeholder")}
                className={cn(fieldClass, "h-10 w-full")}
              />
            </div>
            <div className="max-h-[min(60vh,480px)] overflow-y-auto p-2">
              {loading && (
                <div className="flex justify-center py-6">
                  <Spinner />
                </div>
              )}
              {!loading && query.trim().length < 2 && recent.length > 0 && (
                <div className="px-2 py-1">
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-content-faint">
                    {t("search.recentSearches")}
                  </p>
                  {recent.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setQuery(item)}
                      className="block w-full rounded-md px-2 py-1.5 text-left text-sm text-content-muted hover:bg-bg-hover"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              )}
              {!loading && query.trim().length >= 2 && hits.length === 0 && (
                <p className="px-3 py-6 text-sm text-content-muted">{t("search.noResults")}</p>
              )}
              {!loading &&
                [...grouped.entries()].map(([type, items]) => (
                  <div key={type} className="mb-2">
                    <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-content-faint">
                      {t(`search.category.${type}`, { defaultValue: type })}
                    </p>
                    {items.map((hit) => {
                      const index = flatHits.findIndex(
                        (item) => item.id === hit.id && item.type === hit.type,
                      );
                      return (
                        <button
                          key={`${hit.type}-${hit.id}`}
                          type="button"
                          onClick={() => void openHit(hit)}
                          className={cn(
                            "flex w-full flex-col rounded-md px-2 py-2 text-left hover:bg-bg-hover",
                            index === activeIndex && "bg-bg-hover",
                          )}
                        >
                          <span className="text-sm font-medium text-content">{hit.title}</span>
                          {hit.subtitle && (
                            <span className="text-xs text-content-faint">{hit.subtitle}</span>
                          )}
                          {hit.excerpt && (
                            <span className="mt-0.5 line-clamp-2 text-xs text-content-muted">
                              {hit.excerpt}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
