import { useTranslation } from "react-i18next";
import { formatImportantBadgeCount } from "@orrbit/shared";
import { useNotificationStore } from "../../store/notifications.js";
import { Button } from "../ui/Button.js";
import { Icon } from "../ui/Icons.js";
import { cn } from "../../lib/cn.js";

function formatRelative(iso: string): string {
  const delta = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(delta / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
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
  const items = useNotificationStore((s) => s.items);
  const loading = useNotificationStore((s) => s.loading);
  const nextCursor = useNotificationStore((s) => s.nextCursor);
  const loadNotifications = useNotificationStore((s) => s.loadNotifications);
  const markAllRead = useNotificationStore((s) => s.markAllRead);
  const openNotification = useNotificationStore((s) => s.openNotification);
  const dismiss = useNotificationStore((s) => s.dismiss);
  const setPanelOpen = useNotificationStore((s) => s.setPanelOpen);

  return (
    <div className="absolute right-0 top-full z-50 mt-2 w-[360px] overflow-hidden rounded-lg border border-border bg-bg-panel shadow-xl">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <h2 className="text-sm font-semibold text-content">{t("notifications.title")}</h2>
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => void markAllRead()}>
            {t("notifications.markAllRead")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setPanelOpen(false)}>
            {t("common.close")}
          </Button>
        </div>
      </div>
      <div className="max-h-[420px] overflow-y-auto">
        {loading && items.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-content-faint">
            {t("common.loading")}
          </p>
        ) : items.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-content-muted">
            {t("notifications.empty")}
          </p>
        ) : (
          <ul>
            {items.map((notification) => (
              <li key={notification.id}>
                <button
                  type="button"
                  onClick={() => void openNotification(notification)}
                  className={cn(
                    "flex w-full flex-col gap-0.5 border-b border-border/60 px-3 py-2.5 text-left hover:bg-bg-hover",
                    !notification.readAt && "bg-brand/5",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-content">
                      {t(`notifications.types.${notification.type}`, {
                        defaultValue: notification.type.replaceAll("_", " "),
                      })}
                    </span>
                    <span className="text-[10px] text-content-faint">
                      {formatRelative(notification.createdAt)}
                    </span>
                  </div>
                  <p className="line-clamp-2 text-xs text-content-muted">
                    {notification.preview ?? t("notifications.noPreview")}
                  </p>
                  <div className="mt-1 flex gap-2">
                    <span
                      role="button"
                      tabIndex={0}
                      className="text-[10px] text-content-faint hover:text-danger"
                      onClick={(event) => {
                        event.stopPropagation();
                        void dismiss(notification.id);
                      }}
                    >
                      {t("notifications.dismiss")}
                    </span>
                  </div>
                </button>
              </li>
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
            onClick={() => void loadNotifications(false)}
          >
            {t("common.loadMore")}
          </Button>
        </div>
      )}
    </div>
  );
}
