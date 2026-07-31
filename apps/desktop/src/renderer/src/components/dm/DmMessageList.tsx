import { Fragment, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { DmMessageDTO } from "@orrbit/shared";
import { useDmStore } from "../../store/dm.js";
import { Spinner } from "../ui/Spinner.js";
import { DmMessageItem } from "./DmMessageItem.js";
import { isSameMessageDate, shouldGroupDmMessage } from "./dm-message-layout.js";

const EMPTY_MESSAGES: DmMessageDTO[] = [];

export function DmMessageList({ conversationId }: { conversationId: string }) {
  const { t } = useTranslation();
  const messages = useDmStore((s) => s.messagesByConversation[conversationId] ?? EMPTY_MESSAGES);
  const hasMore = useDmStore((s) => s.hasMoreByConversation[conversationId] ?? false);
  const loadingOlder = useDmStore((s) => s.loadingOlder);
  const loadingMessages = useDmStore((s) => s.loadingMessages);
  const loadOlderMessages = useDmStore((s) => s.loadOlderMessages);
  const markRead = useDmStore((s) => s.markRead);
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastMarkedRef = useRef<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, conversationId]);

  useEffect(() => {
    const last = [...messages].reverse().find((item) => !item.id.startsWith("temp-"));
    if (!last || lastMarkedRef.current === last.id) return;
    lastMarkedRef.current = last.id;
    void markRead(conversationId, last.id);
  }, [messages, conversationId, markRead]);

  if (loadingMessages && messages.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 text-xs text-content-muted">
        <Spinner /> {t("dm.loadingMessages")}
      </div>
    );
  }

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center px-6 text-center">
        <p className="text-xs text-content-faint">{t("dm.emptyThread")}</p>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
      {hasMore && (
        <button
          type="button"
          disabled={loadingOlder}
          onClick={() => void loadOlderMessages(conversationId)}
          className="mx-auto mb-3 flex h-7 items-center gap-2 rounded-md border border-border px-3 text-[11px] text-content-muted hover:bg-bg-hover hover:text-content disabled:opacity-60"
        >
          {loadingOlder && <Spinner className="h-3 w-3" />}
          {t("common.loadMore")}
        </button>
      )}
      {messages.map((message, index) => {
        const previous = messages[index - 1];
        const compact = shouldGroupDmMessage(previous, message);
        const showDate = !previous || !isSameMessageDate(previous.createdAt, message.createdAt);
        return (
          <Fragment key={message.id}>
            {showDate && (
              <div className="my-3 flex items-center gap-3" role="separator">
                <span className="h-px flex-1 bg-border" />
                <time
                  dateTime={message.createdAt}
                  className="text-[10px] font-medium text-content-faint"
                >
                  {new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
                    new Date(message.createdAt),
                  )}
                </time>
                <span className="h-px flex-1 bg-border" />
              </div>
            )}
            <DmMessageItem message={message} conversationId={conversationId} compact={compact} />
          </Fragment>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
}
