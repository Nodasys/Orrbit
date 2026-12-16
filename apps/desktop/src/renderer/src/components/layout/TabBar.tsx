import type {
  ChannelDTO,
  ConversationDTO,
  ConversationSummaryDTO,
  DmConversationListItemDTO,
} from "@orrbit/shared";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { dmConversationTitle } from "../../lib/dm-group-helpers.js";
import { findSettingsNavItem } from "../../settings/navigation.js";
import { useChatStore } from "../../store/chat.js";
import { useConversationStore } from "../../store/conversations.js";
import { useDmStore } from "../../store/dm.js";
import { type AppTab, tabDragShift, tabDragTarget, useTabsStore } from "../../store/tabs.js";
import { NotificationBell } from "../notifications/NotificationCenter.js";
import { Icon, type IconName } from "../ui/Icons.js";
import { DesktopUpdateIndicator } from "../updates/DesktopUpdateHost.js";

const titleCache = new Map<string, string>();
const macTrafficLights = typeof navigator !== "undefined" && /mac/i.test(navigator.platform);

function placeKey(tab: AppTab): string {
  return [
    tab.view,
    tab.workspaceId ?? "",
    tab.selection?.kind ?? "",
    tab.selection?.id ?? "",
    tab.settingsSection,
  ].join("|");
}

function resolveTitle(
  tab: AppTab,
  t: (key: string, options?: { defaultValue?: string }) => string,
  data: {
    channels: ChannelDTO[];
    conversations: ConversationSummaryDTO[];
    selected: ConversationDTO | null;
    dms: DmConversationListItemDTO[];
    workspaceName: string | null;
  },
): string | null {
  if (tab.view === "home") return t("home.title");
  if (tab.view === "settings") {
    const item = findSettingsNavItem(tab.settingsSection);
    return item ? t(item.labelKey) : t("settings.title");
  }
  if (tab.view === "dm") {
    if (tab.selection?.kind !== "dm" || !tab.selection.id) return t("dm.title");
    const dm = data.dms.find((item) => item.id === tab.selection?.id);
    return dm ? dmConversationTitle(dm) : null;
  }
  if (tab.selection?.kind === "channel") {
    return data.channels.find((channel) => channel.id === tab.selection?.id)?.name ?? null;
  }
  if (tab.selection?.kind === "conversation") {
    const row = data.conversations.find((item) => item.id === tab.selection?.id);
    if (row) return row.title;
    if (data.selected?.id === tab.selection.id) return data.selected.title;
    return null;
  }
  return data.workspaceName ?? t("navigation.operationsDesk");
}

const SLIDE = "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";

function tabNodes(row: HTMLElement): HTMLElement[] {
  return [...row.querySelectorAll<HTMLElement>("[data-tab-id]")];
}

function paintTabDrag(
  row: HTMLElement,
  from: number,
  target: number,
  dx: number,
  step: number,
  dragId: string,
  slide: boolean,
): void {
  for (const [index, el] of tabNodes(row).entries()) {
    if (el.dataset.tabId === dragId) {
      el.style.transition = "none";
      el.style.transform = `translate3d(${dx}px, -2px, 0) scale(1.02)`;
      el.style.zIndex = "2";
      continue;
    }
    if (!slide) continue;
    const shift = tabDragShift(index, from, target, step);
    el.style.transition = SLIDE;
    el.style.transform = shift === 0 ? "" : `translate3d(${shift}px, 0, 0)`;
    el.style.zIndex = "";
  }
}

function clearTabDragStyles(row: HTMLElement | null, animate: boolean): void {
  if (!row) return;
  for (const el of tabNodes(row)) {
    el.style.transition = animate ? SLIDE : "none";
    el.style.transform = "";
    el.style.zIndex = "";
  }
}

function tabIcon(tab: AppTab): IconName {
  if (tab.view === "settings") return "settings";
  if (tab.view === "dm") return "message";
  if (tab.selection?.kind === "channel") return "hash";
  if (tab.selection?.kind === "conversation") return "inbox";
  if (tab.view === "home") return "spark";
  return "folder";
}

export function TabBar() {
  const { t } = useTranslation();
  const tabs = useTabsStore((state) => state.tabs);
  const activeId = useTabsStore((state) => state.activeId);
  const rowRef = useRef<HTMLDivElement>(null);
  const settleRef = useRef<Map<string, number> | null>(null);
  const closingLock = useRef<string | null>(null);
  const requestCloseRef = useRef<(id: string) => void>(() => undefined);
  const [dragId, setDragId] = useState<string | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);
  const channels = useChatStore((state) => state.channels);
  const workspaces = useChatStore((state) => state.workspaces);
  const conversations = useConversationStore((state) => state.conversations);
  const selected = useConversationStore((state) => state.selectedConversation);
  const dms = useDmStore((state) => state.conversations);

  requestCloseRef.current = (id: string) => {
    if (closingLock.current) return;
    if (useTabsStore.getState().tabs.length <= 1) {
      void useTabsStore.getState().closeTab(id);
      return;
    }
    const el = document.getElementById(`orrbit-tab-${id}`);
    if (el) {
      el.style.flexGrow = "0";
      el.style.maxWidth = `${el.offsetWidth}px`;
      el.style.overflow = "hidden";
      requestAnimationFrame(() => {
        el.style.transition =
          "max-width 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease, padding 160ms ease";
        el.style.maxWidth = "0px";
        el.style.minWidth = "0";
        el.style.opacity = "0";
        el.style.paddingInline = "0";
      });
    }
    closingLock.current = id;
    setClosingId(id);
    window.setTimeout(() => {
      closingLock.current = null;
      setClosingId((current) => (current === id ? null : current));
      void useTabsStore.getState().closeTab(id);
    }, 160);
  };

  useEffect(() => {
    const close = () => {
      requestCloseRef.current(useTabsStore.getState().activeId);
      return true;
    };
    window.__orrbitCloseTab = close;
    return () => {
      if (window.__orrbitCloseTab === close) delete window.__orrbitCloseTab;
    };
  }, []);

  useLayoutEffect(() => {
    const previous = settleRef.current;
    if (!previous) return;
    settleRef.current = null;
    const row = rowRef.current;
    if (!row) return;
    const nodes = tabNodes(row);
    for (const el of nodes) {
      el.style.transition = "none";
      el.style.transform = "";
      el.style.zIndex = "";
    }
    const placed = nodes.map((el) => ({
      el,
      left: el.getBoundingClientRect().left,
      id: el.dataset.tabId ?? "",
    }));
    for (const item of placed) {
      const before = previous.get(item.id);
      if (before == null) continue;
      const dx = before - item.left;
      if (Math.abs(dx) < 0.5) continue;
      item.el.style.transform = `translate3d(${dx}px, 0, 0)`;
    }
    requestAnimationFrame(() => {
      for (const item of placed) {
        item.el.style.transition = SLIDE;
        item.el.style.transform = "";
        item.el.style.zIndex = "";
      }
    });
  });

  const focusTab = (id: string) => {
    requestAnimationFrame(() => {
      document.getElementById(`orrbit-tab-${id}`)?.focus();
    });
  };

  return (
    <div
      role="tablist"
      aria-label={t("tabs.list")}
      // The strip doubles as the window title bar; native caption buttons overlay its right edge.
      style={{ paddingRight: "calc(var(--caption-reserve) + 0.25rem)" }}
      className={cn(
        "app-drag flex h-9 shrink-0 items-center gap-1 border-b border-border-subtle bg-bg-sidebar pl-2",
        macTrafficLights && "pl-[76px]",
      )}
    >
      <div
        ref={rowRef}
        className="scrollbar-none flex min-w-0 items-center gap-0.5 overflow-x-auto overflow-y-hidden"
      >
        {tabs.map((tab, index) => {
          const active = tab.id === activeId;
          const workspaceName =
            workspaces.find((workspace) => workspace.id === tab.workspaceId)?.name ?? null;
          const resolved = resolveTitle(tab, t, {
            channels,
            conversations,
            selected,
            dms,
            workspaceName,
          });
          const key = placeKey(tab);
          if (resolved) titleCache.set(key, resolved);
          const title = resolved ?? titleCache.get(key) ?? t("tabs.untitled");
          return (
            <div
              key={tab.id}
              id={`orrbit-tab-${tab.id}`}
              role="tab"
              aria-selected={active}
              aria-controls="orrbit-tab-panel"
              tabIndex={active ? 0 : -1}
              title={title}
              data-tab-id={tab.id}
              onMouseDown={(event) => {
                if (event.button === 1) event.preventDefault();
              }}
              onPointerDown={(event) => {
                if (event.button !== 0 || closingId === tab.id) return;
                if ((event.target as HTMLElement).closest("button")) return;
                const row = rowRef.current;
                if (!row) return;
                if (!active) void useTabsStore.getState().activateTab(tab.id);
                const tabEl = event.currentTarget;
                const startX = event.clientX;
                const pointerId = event.pointerId;
                const from = index;
                let dragging = false;
                let target = from;
                let step = tabEl.offsetWidth;
                const move = (ev: PointerEvent) => {
                  if (ev.pointerId !== pointerId) return;
                  const dx = ev.clientX - startX;
                  if (!dragging && Math.abs(dx) < 5) return;
                  if (!dragging) {
                    dragging = true;
                    const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0;
                    step = tabEl.offsetWidth + gap;
                    setDragId(tab.id);
                  }
                  const next = tabDragTarget(from, dx, step, useTabsStore.getState().tabs.length);
                  const slide = next !== target;
                  target = next;
                  paintTabDrag(row, from, target, dx, step, tab.id, slide);
                };
                const up = (ev: PointerEvent) => {
                  if (ev.pointerId !== pointerId) return;
                  window.removeEventListener("pointermove", move);
                  window.removeEventListener("pointerup", up);
                  setDragId(null);
                  if (!dragging) return;
                  if (target === from) clearTabDragStyles(row, true);
                  else {
                    const positions = new Map<string, number>();
                    for (const el of tabNodes(row)) {
                      const id = el.dataset.tabId;
                      if (id) positions.set(id, el.getBoundingClientRect().left);
                    }
                    settleRef.current = positions;
                    useTabsStore.getState().moveTab(tab.id, target);
                  }
                  const stopClick = (click: MouseEvent) => {
                    click.preventDefault();
                    click.stopPropagation();
                    window.removeEventListener("click", stopClick, true);
                  };
                  window.addEventListener("click", stopClick, true);
                };
                window.addEventListener("pointermove", move);
                window.addEventListener("pointerup", up);
              }}
              onAuxClick={(event) => {
                if (event.button !== 1) return;
                event.preventDefault();
                requestCloseRef.current(tab.id);
              }}
              onClick={() => {
                if (!active) void useTabsStore.getState().activateTab(tab.id);
              }}
              onKeyDown={(event) => {
                if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                event.preventDefault();
                const delta = event.key === "ArrowRight" ? 1 : -1;
                const next = tabs[(index + delta + tabs.length) % tabs.length];
                if (!next) return;
                void useTabsStore.getState().activateTab(next.id);
                focusTab(next.id);
              }}
              className={cn(
                "orrbit-tab app-no-drag group relative flex h-7 w-[11.5rem] min-w-[6rem] shrink cursor-default items-center gap-1.5 rounded-md pl-2.5 pr-1 outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
                dragId === tab.id && "orrbit-tab-lift cursor-grabbing",
                closingId === tab.id && "orrbit-tab-closing",
                active
                  ? "bg-bg-hover text-content"
                  : "text-content-muted hover:bg-bg-hover/60 hover:text-content",
              )}
            >
              <Icon
                name={tabIcon(tab)}
                size={13}
                className={cn("shrink-0", active ? "text-brand" : "text-content-faint")}
              />
              <span className="min-w-0 flex-1 truncate text-xs font-medium">{title}</span>
              <button
                type="button"
                aria-label={t("tabs.close", { title })}
                title={t("tabs.close", { title })}
                onClick={(event) => {
                  event.stopPropagation();
                  requestCloseRef.current(tab.id);
                }}
                className={cn(
                  "shrink-0 rounded p-0.5 text-content-faint hover:bg-bg-hover hover:text-content",
                  active ? "visible" : "invisible group-hover:visible group-focus-within:visible",
                )}
              >
                <Icon name="close" size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        aria-label={t("tabs.new")}
        title={t("tabs.new")}
        onClick={() => useTabsStore.getState().openTab()}
        className="app-no-drag flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-content-faint hover:bg-bg-hover hover:text-content"
      >
        <Icon name="plus" size={14} />
      </button>
      <div className="min-w-4 flex-1 self-stretch" />
      <div className="app-no-drag flex shrink-0 items-center gap-0.5">
        <DesktopUpdateIndicator />
        <NotificationBell />
      </div>
    </div>
  );
}
