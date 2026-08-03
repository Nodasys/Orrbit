import type { ScheduledMessageDTO } from "@orrbit/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api.js";

export function ScheduledMessagesPanel({
  channelId,
  dmConversationId,
}: {
  channelId?: string;
  dmConversationId?: string;
}) {
  const { t } = useTranslation();
  const [items, setItems] = useState<ScheduledMessageDTO[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = () => {
    setLoading(true);
    void api
      .listScheduledMessages({
        channelId,
        dmConversationId,
        status: "all",
        limit: 50,
      })
      .then((r) => setItems(r.scheduled))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    reload();
  }, [reload]);

  if (loading) {
    return (
      <p className="p-3 text-[12px] text-content-faint">
        {t("common.loading", { defaultValue: "Loading…" })}
      </p>
    );
  }

  if (items.length === 0) {
    return (
      <p className="p-3 text-[12px] text-content-faint">
        {t("composer.noScheduled", { defaultValue: "No scheduled messages" })}
      </p>
    );
  }

  return (
    <div className="space-y-2 p-3">
      {items.map((item) => (
        <div key={item.id} className="rounded-md border border-border bg-bg-panel px-3 py-2">
          <p className="truncate text-sm text-content">
            {item.content || t("composer.attachmentsOnly", { defaultValue: "Attachments" })}
          </p>
          <p className="mt-1 text-[11px] text-content-faint">
            {new Date(item.scheduledFor).toLocaleString()} · {item.status}
            {item.failureReason ? ` · ${item.failureReason}` : ""}
          </p>
          <div className="mt-2 flex gap-2">
            {item.status === "scheduled" && (
              <>
                <button
                  type="button"
                  className="rounded px-2 py-1 text-[11px] text-brand hover:bg-bg-hover"
                  onClick={() => void api.sendScheduledMessageNow(item.id).then(reload)}
                >
                  {t("composer.sendNow", { defaultValue: "Send now" })}
                </button>
                <button
                  type="button"
                  className="rounded px-2 py-1 text-[11px] text-content-muted hover:bg-bg-hover"
                  onClick={() => void api.cancelScheduledMessage(item.id).then(reload)}
                >
                  {t("common.cancel", { defaultValue: "Cancel" })}
                </button>
              </>
            )}
            {item.status === "failed" && (
              <button
                type="button"
                className="rounded px-2 py-1 text-[11px] text-brand hover:bg-bg-hover"
                onClick={() => void api.sendScheduledMessageNow(item.id).then(reload)}
              >
                {t("composer.retry", { defaultValue: "Retry" })}
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
