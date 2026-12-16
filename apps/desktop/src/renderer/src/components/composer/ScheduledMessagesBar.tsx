import { type ScheduledMessageDTO, SOCKET_EVENTS } from "@orrbit/shared";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { socketManager } from "../../lib/socket.js";
import { Icon } from "../ui/Icons.js";

const PENDING = new Set<ScheduledMessageDTO["status"]>(["scheduled", "preparing", "sending"]);

/** Pending and failed scheduled messages of one channel, kept fresh from socket events. */
function useScheduledMessages(channelId: string) {
  const [items, setItems] = useState<ScheduledMessageDTO[]>([]);

  const reload = useCallback(() => {
    void api
      .listScheduledMessages({ channelId, status: "all", limit: 50 })
      .then((r) =>
        setItems(
          r.scheduled
            .filter((item) => PENDING.has(item.status) || item.status === "failed")
            .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor)),
        ),
      )
      .catch(() => undefined);
  }, [channelId]);

  useEffect(() => {
    setItems([]);
    reload();
    const events = [
      SOCKET_EVENTS.SCHEDULED_MESSAGE_UPDATED,
      SOCKET_EVENTS.SCHEDULED_MESSAGE_SENT,
      SOCKET_EVENTS.SCHEDULED_MESSAGE_FAILED,
    ];
    const detach = socketManager.bindSocket(`scheduled-${channelId}`, (socket) => {
      for (const event of events) socket.on(event, reload);
      return () => {
        for (const event of events) socket.off(event, reload);
      };
    });
    const reconnect = socketManager.onTransportConnected(reload);
    return () => {
      detach();
      reconnect();
    };
  }, [channelId, reload]);

  return { items, reload };
}

export function ScheduledMessagesBar({ channelId }: { channelId: string }) {
  const { t, i18n } = useTranslation();
  const { items, reload } = useScheduledMessages(channelId);
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (items.length === 0) return null;

  const failed = items.filter((item) => item.status === "failed").length;
  const formatWhen = (iso: string) =>
    new Date(iso).toLocaleString(i18n.language, {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  const act = (id: string, fn: () => Promise<unknown>) => {
    setBusyId(id);
    void fn()
      .catch(() => undefined)
      .finally(() => {
        setBusyId(null);
        reload();
      });
  };

  return (
    <div className="mb-2 overflow-hidden rounded-xl border border-border-subtle bg-bg-raised/60">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-content-muted hover:text-content"
      >
        <Icon name="clock" size={14} className="text-brand" />
        <span className="font-medium">{t("composer.scheduledCount", { count: items.length })}</span>
        {failed > 0 && (
          <span className="rounded-full bg-danger/15 px-1.5 py-0.5 text-[10.5px] font-medium text-danger">
            {t("composer.scheduledFailedCount", { count: failed })}
          </span>
        )}
        <Icon
          name="chevron"
          size={14}
          className={cn("ml-auto text-content-faint transition-transform", open && "rotate-90")}
        />
      </button>
      {open && (
        <ul className="max-h-56 space-y-0.5 overflow-y-auto border-t border-border-subtle p-1">
          {items.map((item) => {
            const isFailed = item.status === "failed";
            const busy = busyId === item.id || item.status !== "scheduled";
            return (
              <li
                key={item.id}
                className="group flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-bg-hover/60"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] text-content">
                    {item.content ||
                      t("composer.attachmentsOnly", { count: item.attachmentIds.length })}
                  </p>
                  <p
                    className={cn(
                      "truncate text-[11px]",
                      isFailed ? "text-danger" : "text-content-faint",
                    )}
                    title={item.failureReason ?? undefined}
                  >
                    {isFailed
                      ? t("composer.scheduledFailed")
                      : t("composer.scheduledFor", { when: formatWhen(item.scheduledFor) })}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyId === item.id || (!isFailed && busy)}
                  onClick={() => act(item.id, () => api.sendScheduledMessageNow(item.id))}
                  className="shrink-0 rounded-md px-2 py-1 text-[11px] font-medium text-brand hover:bg-brand/10 disabled:opacity-50"
                >
                  {isFailed ? t("composer.retry") : t("composer.sendNow")}
                </button>
                {!isFailed && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => act(item.id, () => api.cancelScheduledMessage(item.id))}
                    aria-label={t("composer.cancelScheduled")}
                    title={t("composer.cancelScheduled")}
                    className="shrink-0 rounded-md p-1 text-content-faint hover:bg-bg-hover hover:text-danger disabled:opacity-50"
                  >
                    <Icon name="close" size={14} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
