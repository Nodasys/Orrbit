import type { NotificationDTO } from "@orrbit/shared";
import { formatImportantBadgeCount } from "@orrbit/shared";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import {
  assertFriendlyNotificationLabel,
  formatNotificationRelative,
  groupNotifications,
  notificationIcon,
  notificationTitleParts,
  type NotificationFilterId,
} from "../../lib/notification-ui.js";
import { useNotificationStore } from "../../store/notifications.js";
import { useUiStore } from "../../store/ui.js";
import { Avatar } from "../ui/Avatar.js";
import { Button } from "../ui/Button.js";
import { Icon, type IconName } from "../ui/Icons.js";

const FILTERS: NotificationFilterId[] = [
  "all",
  "unread",
  "mentions",
  "messages",
  "calls",
  "invites",
  "other",
];

function formatRelative(iso: string): string {
  return formatNotificationRelative(iso);
}

export function NotificationBell() {
  const { t } = useTranslation();
  const summary = useNotificationStore((s) => s.summary);
  const panelOpen = useNotificationStore((s) => s.panelOpen);
  const setPanelOpen = useNotificationStore((s) => s.setPanelOpen);
  const label = formatImportantBadgeCount(summary.global.importantCount);

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        aria-label={t("notifications.bellAria", {
          count: summary.global.importantCount,
        })}
        aria-expanded={panelOpen}
        aria-haspopup="dialog"
        onClick={() => setPanelOpen(!panelOpen)}
        className="app-no-drag relative flex h-8 w-8 items-center justify-center rounded-md text-content-muted hover:bg-bg-hover hover:text-content"
      >
        <Icon name="bell" size={16} />
        {label ? (
          <span className="absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-brand-fg">
            {label}
          </span>
        ) : summary.global.hasUnread ? (
          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-danger" />
        ) : null}
      </button>
      {panelOpen && <NotificationPanel />}
    </div>
  );
}

function NotificationPanel() {
  const { t } = useTranslation();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const items = useNotificationStore((s) => s.items);
  const loading = useNotificationStore((s) => s.loading);
  const nextCursor = useNotificationStore((s) => s.nextCursor);
  const filter = useNotificationStore((s) => s.filter);
  const error = useNotificationStore((s) => s.error);
  const loadNotifications = useNotificationStore((s) => s.loadNotifications);
  const markAllRead = useNotificationStore((s) => s.markAllRead);
  const clearRead = useNotificationStore((s) => s.clearRead);
  const setFilter = useNotificationStore((s) => s.setFilter);
  const setPanelOpen = useNotificationStore((s) => s.setPanelOpen);
  const [menuOpen, setMenuOpen] = useState(false);

  const rows = useMemo(() => groupNotifications(items), [items]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setPanelOpen(false);
      }
    };
    const onPointer = (event: MouseEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) {
        setPanelOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
    };
  }, [setPanelOpen]);

  const emptyCopy =
    filter === "mentions"
      ? t("notifications.emptyMentions")
      : filter === "unread"
        ? t("notifications.emptyUnread")
        : filter === "calls"
          ? t("notifications.emptyCalls")
          : t("notifications.empty");

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      className="absolute right-0 top-full z-50 mt-2 flex w-[380px] max-w-[min(380px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-border bg-bg-panel shadow-xl"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
        <h2 id={titleId} className="text-sm font-semibold text-content">
          {t("notifications.title")}
        </h2>
        <div className="flex items-center gap-0.5">
          <Button size="sm" variant="ghost" onClick={() => void markAllRead()}>
            {t("notifications.markAllRead")}
          </Button>
          <div className="relative">
            <Button
              size="sm"
              variant="ghost"
              aria-label={t("notifications.moreActions")}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <Icon name="more" size={14} />
            </Button>
            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full z-10 mt-1 min-w-[180px] rounded-md border border-border bg-bg-panel py-1 shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-content hover:bg-bg-hover"
                  onClick={() => {
                    setMenuOpen(false);
                    void clearRead();
                  }}
                >
                  <Icon name="trash" size={12} />
                  {t("notifications.clearRead")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-content hover:bg-bg-hover"
                  onClick={() => {
                    setMenuOpen(false);
                    setPanelOpen(false);
                    useUiStore.getState().openSettings("application.notifications");
                  }}
                >
                  <Icon name="settings" size={12} />
                  {t("notifications.openSettings")}
                </button>
              </div>
            )}
          </div>
          <Button
            size="sm"
            variant="ghost"
            aria-label={t("common.close")}
            onClick={() => setPanelOpen(false)}
          >
            <Icon name="close" size={14} />
          </Button>
        </div>
      </div>

      <div
        className="flex gap-1 overflow-x-auto border-b border-border px-2 py-2"
        role="tablist"
        aria-label={t("notifications.filters")}
      >
        {FILTERS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filter === id}
            onClick={() => setFilter(id)}
            className={cn(
              "shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
              filter === id
                ? "bg-brand/15 text-brand"
                : "text-content-muted hover:bg-bg-hover hover:text-content",
            )}
          >
            {t(`notifications.filtersList.${id}`)}
          </button>
        ))}
      </div>

      <div className="max-h-[440px] overflow-y-auto" aria-live="polite" aria-relevant="additions">
        {error ? <p className="px-3 py-4 text-center text-xs text-danger">{error}</p> : null}
        {loading && items.length === 0 ? (
          <p className="px-3 py-8 text-center text-xs text-content-faint">{t("common.loading")}</p>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <Icon name="inbox" size={22} className="text-content-faint" />
            <p className="text-sm font-medium text-content">{emptyCopy}</p>
            <p className="text-xs text-content-muted">{t("notifications.emptyHint")}</p>
          </div>
        ) : (
          <ul role="list">
            {rows.map((row) => (
              <NotificationRow
                key={row.key}
                notification={row.primary}
                count={row.count}
                ids={row.ids}
              />
            ))}
          </ul>
        )}
      </div>

      {nextCursor && (
        <div className="border-t border-border p-2">
          <Button
            size="sm"
            variant="ghost"
            className="w-full"
            disabled={loading}
            onClick={() => void loadNotifications(false)}
          >
            {t("common.loadMore")}
          </Button>
        </div>
      )}
    </div>
  );
}

function NotificationRow({
  notification,
  count,
  ids,
}: {
  notification: NotificationDTO;
  count: number;
  ids: string[];
}) {
  const { t } = useTranslation();
  const openNotification = useNotificationStore((s) => s.openNotification);
  const markRead = useNotificationStore((s) => s.markRead);
  const dismiss = useNotificationStore((s) => s.dismiss);
  const [actionsOpen, setActionsOpen] = useState(false);
  const parts = notificationTitleParts(notification);
  const kindLabel = t(`notifications.kinds.${parts.kindKey}`);
  const iconName: IconName = notificationIcon(notification.type);
  const unread = !notification.readAt;
  const actor = parts.actor;
  const title =
    count > 1 && actor
      ? t("notifications.groupTitle", { name: actor, count })
      : actor
        ? actor
        : kindLabel;
  const subtitle =
    count > 1
      ? kindLabel
      : parts.preview
        ? parts.preview
        : t(`notifications.kinds.${parts.kindKey}`);

  if (!assertFriendlyNotificationLabel(kindLabel) || !assertFriendlyNotificationLabel(title)) {
    // Defensive: never render raw enums if a translation is missing.
    return null;
  }

  return (
    <li>
      <div
        className={cn(
          "group relative flex w-full gap-2.5 border-b border-border/50 px-3 py-2.5 text-left transition-colors hover:bg-bg-hover",
          unread && "bg-brand/[0.04]",
        )}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 gap-2.5 text-left"
          onClick={() => void openNotification(notification)}
        >
          <div className="relative mt-0.5 shrink-0">
            {actor ? (
              <Avatar name={actor} size={32} />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded-md bg-bg-elevated text-content-muted">
                <Icon name={iconName} size={15} />
              </span>
            )}
            {actor ? (
              <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-bg-panel bg-bg-elevated text-content-muted">
                <Icon name={iconName} size={9} />
              </span>
            ) : null}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="truncate text-xs font-semibold text-content">{title}</p>
              <span className="shrink-0 text-[10px] tabular-nums text-content-faint">
                {formatRelative(notification.createdAt)}
              </span>
            </div>
            <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-content-muted">
              {subtitle}
            </p>
            <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-content-faint">
              {kindLabel}
            </p>
          </div>
          {unread ? (
            <span
              aria-label={t("notifications.unread")}
              className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand"
            />
          ) : (
            <span className="w-2 shrink-0" />
          )}
        </button>
        <div className="absolute right-2 top-2 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100">
          <Button
            size="sm"
            variant="ghost"
            aria-label={t("notifications.rowActions")}
            onClick={(event) => {
              event.stopPropagation();
              setActionsOpen((open) => !open);
            }}
          >
            <Icon name="more" size={13} />
          </Button>
          {actionsOpen && (
            <div
              role="menu"
              className="absolute right-0 top-full z-10 mt-1 min-w-[150px] rounded-md border border-border bg-bg-panel py-1 shadow-lg"
            >
              {unread ? (
                <button
                  type="button"
                  role="menuitem"
                  className="block w-full px-3 py-1.5 text-left text-xs hover:bg-bg-hover"
                  onClick={(event) => {
                    event.stopPropagation();
                    setActionsOpen(false);
                    void markRead(ids);
                  }}
                >
                  {t("notifications.markRead")}
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                className="block w-full px-3 py-1.5 text-left text-xs text-danger hover:bg-bg-hover"
                onClick={(event) => {
                  event.stopPropagation();
                  setActionsOpen(false);
                  for (const id of ids) void dismiss(id);
                }}
              >
                {t("notifications.remove")}
              </button>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
