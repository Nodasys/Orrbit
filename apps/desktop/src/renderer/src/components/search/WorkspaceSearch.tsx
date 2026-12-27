import type { WorkspaceSearchHitDTO } from "@orrbit/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { LocalSearchHit } from "../../../../preload/bridge-types.js";
import { pushDismissHandler } from "../../commands/dismiss.js";
import { useShortcutLabel } from "../../commands/search.js";
import { api } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { snippetParts } from "../../lib/local-index.js";
import { useChatStore } from "../../store/chat.js";
import { useConversationStore } from "../../store/conversations.js";
import { useMessageUiStore } from "../../store/messageUi.js";
import { useUiStore } from "../../store/ui.js";
import { Icon } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";

const RECENT_KEY = "orrbit:recent-searches";
/** The local core answers in milliseconds: barely wait for typing to pause. */
const LOCAL_DEBOUNCE_MS = 40;

/** A server hit, or a message found by the local core (with its highlighted excerpt). */
type DisplayHit = WorkspaceSearchHitDTO & { local?: LocalSearchHit };

function Snippet({ text }: { text: string }) {
  return (
    <>
      {snippetParts(text).map((part, index) =>
        part.match ? (
          <mark key={index} className="rounded-sm bg-brand/20 px-0.5 text-content">
            {part.text}
          </mark>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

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

/** Sidebar entry point for the workspace search (also Ctrl/Cmd+F). */
export function WorkspaceSearchButton() {
  const { t } = useTranslation();
  const setOpen = useUiStore((s) => s.setWorkspaceSearchOpen);
  const shortcut = useShortcutLabel("search.currentView");
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      title={shortcut ? `${t("search.placeholder")} · ${shortcut}` : t("search.placeholder")}
      className="app-no-drag group flex h-8 w-full items-center gap-2 rounded-lg border border-border-subtle bg-bg/60 px-2.5 text-left text-[13px] text-content-faint transition-colors duration-150 hover:border-border hover:bg-bg hover:text-content-muted"
    >
      <Icon name="search" size={14} className="shrink-0" />
      <span className="min-w-0 flex-1 truncate">{t("search.short")}</span>
      {shortcut && (
        <kbd className="shrink-0 rounded-md bg-bg-hover px-1.5 py-px font-sans text-[10px] font-medium text-content-faint">
          {shortcut}
        </kbd>
      )}
    </button>
  );
}

/** Message, channel and conversation search for the active workspace. Mounted once. */
export function WorkspaceSearchDialog() {
  const { t } = useTranslation();
  const workspace = useChatStore((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId));
  const workspaceId = workspace?.id ?? null;
  const selectChannel = useChatStore((s) => s.selectChannel);
  const selectUiChannel = useUiStore((s) => s.selectChannel);
  const selectConversation = useConversationStore((s) => s.selectConversation);
  const requestedOpen = useUiStore((s) => s.workspaceSearchOpen);
  const inWorkspace = useUiStore((s) => s.activeView === "workspace");
  const setOpen = useUiStore((s) => s.setWorkspaceSearchOpen);
  // Workspace search only makes sense inside a workspace: leaving it closes the dialog.
  const open = requestedOpen && inWorkspace;
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<WorkspaceSearchHitDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [serverFailed, setServerFailed] = useState(false);
  const [local, setLocal] = useState<{ hits: LocalSearchHit[]; tookMs: number } | null>(null);
  const channels = useChatStore((s) => s.channels);
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (requestedOpen && !inWorkspace) setOpen(false);
  }, [requestedOpen, inWorkspace, setOpen]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    return pushDismissHandler(() => {
      setOpen(false);
      return true;
    });
  }, [open, setOpen]);

  useEffect(() => {
    if (!open || !workspaceId || query.trim().length < 2) {
      setHits([]);
      setServerFailed(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setLoading(true);
      void api
        .searchWorkspace(workspaceId, { q: query.trim(), limit: 20 })
        .then((result) => {
          setHits(result.hits);
          setServerFailed(false);
        })
        .catch(() => {
          // Offline or unreachable: what this computer found still shows.
          setHits([]);
          setServerFailed(true);
        })
        .finally(() => setLoading(false));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [open, workspaceId, query]);

  // The local core (Rust, on this computer): instant, and works offline.
  useEffect(() => {
    const core = window.orrbit?.localCore;
    if (!open || !workspaceId || !core || query.trim().length < 2) {
      setLocal(null);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      void core
        .search({ q: query.trim(), workspaceId, limit: 20 })
        .then((result) => {
          if (alive) setLocal(result);
        })
        .catch(() => {
          if (alive) setLocal(null);
        });
    }, LOCAL_DEBOUNCE_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [open, workspaceId, query]);

  const channelNames = useMemo(
    () => new Map(channels.map((channel) => [channel.id, channel.name])),
    [channels],
  );

  /** Server hits first; then what only this computer knows (older pages, offline). */
  const flatHits = useMemo<DisplayHit[]>(() => {
    const known = new Set(hits.map((hit) => hit.messageId).filter(Boolean));
    const localOnly: DisplayHit[] = (local?.hits ?? [])
      .filter((hit) => !known.has(hit.id))
      .map((hit) => ({
        id: `local-${hit.id}`,
        type: "message",
        title: hit.authorName || t("search.localUnknownAuthor"),
        subtitle: channelNames.has(hit.scopeId) ? `#${channelNames.get(hit.scopeId)}` : null,
        excerpt: null,
        channelId: hit.scope === "dm" ? null : hit.scopeId,
        channelName: channelNames.get(hit.scopeId) ?? null,
        conversationId: hit.scope === "dm" ? hit.scopeId : null,
        messageId: hit.id,
        url: null,
        authorName: hit.authorName,
        createdAt: new Date(hit.createdAt).toISOString(),
        local: hit,
      }));
    return [...hits, ...localOnly];
  }, [hits, local, channelNames, t]);

  const grouped = useMemo(() => {
    const groups = new Map<string, DisplayHit[]>();
    for (const hit of flatHits) {
      const key = hit.local ? "local" : hit.type;
      const list = groups.get(key) ?? [];
      list.push(hit);
      groups.set(key, list);
    }
    return groups;
  }, [flatHits]);

  const openHit = async (hit: DisplayHit) => {
    saveRecent(query);
    setRecent(loadRecent());
    setOpen(false);
    if (hit.type === "channel" && hit.channelId) {
      await selectChannel(hit.channelId);
      selectUiChannel(hit.channelId);
      return;
    }
    if (hit.type === "conversation" && hit.conversationId) {
      useUiStore.getState().selectConversation(hit.conversationId);
      await selectConversation(hit.conversationId);
      return;
    }
    if ((hit.type === "message" || hit.type === "link") && hit.channelId) {
      await selectChannel(hit.channelId);
      selectUiChannel(hit.channelId);
      if (hit.messageId) {
        // Land on the message itself, loading the history around it when needed.
        const messageId = hit.messageId;
        useMessageUiStore.getState().setHighlightMessageId(messageId);
        await useChatStore.getState().jumpToMessage(hit.channelId, messageId);
        window.setTimeout(() => {
          if (useMessageUiStore.getState().highlightMessageId === messageId) {
            useMessageUiStore.getState().setHighlightMessageId(null);
          }
        }, 2200);
      }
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

  if (!open) return null;

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-[70] flex items-start justify-center bg-overlay/50 p-6 pt-[12vh]"
          onMouseDown={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("search.placeholder")}
            className="w-full max-w-2xl overflow-hidden rounded-xl border border-border bg-bg-panel shadow-theme"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-border px-4">
              <Icon name="search" size={16} className="shrink-0 text-content-faint" />
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={onKeyDown}
                placeholder={
                  workspace
                    ? t("search.placeholderNamed", { workspace: workspace.name })
                    : t("search.placeholder")
                }
                className="h-12 min-w-0 flex-1 bg-transparent text-sm text-content outline-none placeholder:text-content-faint"
              />
              {loading && <Spinner className="h-4 w-4" />}
            </div>
            <div className="max-h-[min(60vh,480px)] overflow-y-auto p-2">
              {query.trim().length < 2 && recent.length === 0 && (
                <p className="px-3 py-6 text-center text-sm text-content-faint">
                  {t("search.hint")}
                </p>
              )}
              {query.trim().length < 2 && recent.length > 0 && (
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
              {serverFailed && query.trim().length >= 2 && (
                <p className="mx-2 mb-2 flex items-center gap-2 rounded-lg bg-warning/10 px-3 py-2 text-xs text-content-muted">
                  <Icon name="wifiOff" size={13} className="shrink-0 text-warning" />
                  {t("search.offlineLocal")}
                </p>
              )}
              {!loading && query.trim().length >= 2 && flatHits.length === 0 && (
                <p className="px-3 py-6 text-sm text-content-muted">{t("search.noResults")}</p>
              )}
              {[...grouped.entries()].map(([type, items]) => (
                <div key={type} className="mb-2">
                  <p className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-content-faint">
                    {type === "local" && <Icon name="spark" size={11} className="text-brand" />}
                    {type === "local"
                      ? t("search.localCategory")
                      : t(`search.category.${type}`, { defaultValue: type })}
                    {type === "local" && local && (
                      <span className="font-normal normal-case tracking-normal">
                        · {t("search.localTook", { ms: Math.max(1, Math.round(local.tookMs)) })}
                      </span>
                    )}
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
                        onMouseEnter={() => setActiveIndex(index)}
                        className={cn(
                          "flex w-full flex-col rounded-md px-2 py-2 text-left",
                          index === activeIndex && "bg-bg-hover",
                        )}
                      >
                        <span className="text-sm font-medium text-content">{hit.title}</span>
                        {hit.subtitle && (
                          <span className="text-xs text-content-faint">{hit.subtitle}</span>
                        )}
                        {hit.local ? (
                          <span className="mt-0.5 line-clamp-2 text-xs text-content-muted">
                            <Snippet text={hit.local.snippet} />
                          </span>
                        ) : (
                          hit.excerpt && (
                            <span className="mt-0.5 line-clamp-2 text-xs text-content-muted">
                              {hit.excerpt}
                            </span>
                          )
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
