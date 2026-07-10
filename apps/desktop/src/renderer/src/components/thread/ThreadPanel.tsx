import { useTranslation } from "react-i18next";
import type { MessageDTO } from "@orrbit/shared";
import { MessageItem } from "../MessageItem.js";
import { MessageComposer } from "../MessageComposer.js";
import { Spinner } from "../ui/Spinner.js";
import { useThreadStore } from "../../store/thread.js";
import { useChatStore } from "../../store/chat.js";
import { useAuthStore } from "../../store/auth.js";
import { Icon } from "../ui/Icons.js";

const EMPTY_REPLIES: MessageDTO[] = [];

export function ThreadPanel() {
  const { t } = useTranslation();
  const activeThreadId = useThreadStore((s) => s.activeThreadId);
  const rootMessage = useThreadStore((s) => s.rootMessage);
  const replies = useThreadStore((s) => {
    const threadId = s.activeThreadId;
    if (!threadId) return EMPTY_REPLIES;
    return s.repliesByThread[threadId] ?? EMPTY_REPLIES;
  });
  const loading = useThreadStore((s) => s.loadingThread);
  const sending = useThreadStore((s) => s.sendingReply);
  const error = useThreadStore((s) => s.error);
  const closeThread = useThreadStore((s) => s.closeThread);
  const channel = useChatStore((s) =>
    s.channels.find((item) => item.id === rootMessage?.channelId) ?? null,
  );
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);

  if (!activeThreadId) return null;

  return (
    <aside className="flex h-full min-h-0 w-[320px] shrink-0 flex-col border-l border-border bg-bg-raised">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-border px-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-content">{t("message.thread")}</p>
          {channel && (
            <p className="truncate text-[11px] text-content-faint">#{channel.name}</p>
          )}
        </div>
        <button
          type="button"
          onClick={closeThread}
          className="rounded-md p-1 text-content-faint hover:bg-bg-hover hover:text-content"
          title={t("message.closeThread")}
        >
          <Icon name="close" size={14} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
        {loading && (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        )}
        {error && <p className="px-2 text-sm text-danger">{error}</p>}
        {rootMessage && (
          <div className="mb-4 border-b border-border pb-3">
            <MessageItem
              message={rootMessage}
              showHeader
              isOwn={rootMessage.author.id === currentUserId}
              groupStart
              inThread
            />
            <p className="mt-2 px-3 text-[11px] text-content-faint">
              {rootMessage.thread?.replyCount === 1
                ? t("message.oneReply")
                : t("message.replies", { count: rootMessage.thread?.replyCount ?? replies.length })}
            </p>
          </div>
        )}
        {replies.map((message, index) => (
          <MessageItem
            key={message.id}
            message={message}
            showHeader={
              index === 0 ||
              replies[index - 1]?.author.id !== message.author.id
            }
            isOwn={message.author.id === currentUserId}
            groupStart={
              index === 0 ||
              replies[index - 1]?.author.id !== message.author.id
            }
            inThread
          />
        ))}
      </div>

      {rootMessage && channel && (
        <div className="shrink-0 border-t border-border p-3">
          <MessageComposer
            channelId={channel.id}
            channelName={channel.name}
            threadRootMessageId={activeThreadId}
            disabled={sending}
          />
        </div>
      )}
    </aside>
  );
}
