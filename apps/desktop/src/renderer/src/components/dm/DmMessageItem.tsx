import { useTranslation } from "react-i18next";
import type { DmMessageDTO } from "@orrbit/shared";
import { useAuthStore } from "../../store/auth.js";
import { useDmStore } from "../../store/dm.js";
import { cn } from "../../lib/cn.js";
import { Avatar } from "../ui/Avatar.js";
import { Button } from "../ui/Button.js";

export function DmMessageItem({
  message,
  conversationId,
}: {
  message: DmMessageDTO;
  conversationId: string;
}) {
  const { t } = useTranslation();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const setReplyTarget = useDmStore((s) => s.setReplyTarget);
  const toggleReaction = useDmStore((s) => s.toggleReaction);
  const retryMessage = useDmStore((s) => s.retryMessage);
  const isMine = message.senderId === currentUserId;
  const senderName =
    message.sender?.nickname ||
    message.sender?.displayName ||
    message.sender?.username ||
    t("dm.unknownUser");

  if (message.type === "system") {
    return (
      <div className="flex justify-center py-1.5">
        <p className="max-w-md text-center text-[11px] text-content-faint">{message.content}</p>
      </div>
    );
  }

  if (message.hiddenForMe) return null;

  const deleted = Boolean(message.deletedAt);

  return (
    <div
      data-message-id={message.id}
      className={cn("group flex gap-2 px-1 py-1.5", isMine ? "flex-row-reverse" : "flex-row")}
    >
      {!isMine && (
        <Avatar name={senderName} avatarUrl={message.sender?.avatarUrl} size={28} />
      )}
      <div className={cn("min-w-0 max-w-[75%]", isMine && "items-end")}>
        {!isMine && (
          <p className="mb-0.5 text-[11px] font-medium text-content-muted">{senderName}</p>
        )}
        {message.replyTo && (
          <div className="mb-1 rounded-md border-l-2 border-brand/60 bg-bg-raised/70 px-2 py-1">
            <p className="text-[10px] text-content-faint">
              {t("dm.replyingTo", { author: message.replyTo.senderName })}
            </p>
            <p className="truncate text-[11px] text-content-muted">
              {message.replyTo.unavailable
                ? t("dm.messageUnavailable")
                : message.replyTo.content}
            </p>
          </div>
        )}
        <div
          className={cn(
            "rounded-lg px-3 py-2 text-sm leading-5",
            isMine ? "bg-brand text-white" : "bg-bg-raised text-content",
            deleted && "italic opacity-70",
          )}
        >
          {deleted ? t("dm.messageDeleted") : message.content}
          {message.editedAt && !deleted && (
            <span className={cn("ml-2 text-[10px]", isMine ? "text-white/70" : "text-content-faint")}>
              {t("dm.edited")}
            </span>
          )}
        </div>
        {message.reactions.length > 0 && (
          <div className={cn("mt-1 flex flex-wrap gap-1", isMine && "justify-end")}>
            {message.reactions.map((reaction) => (
              <button
                key={reaction.emojiUnified}
                type="button"
                onClick={() => void toggleReaction(conversationId, message.id, reaction.emoji)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]",
                  reaction.reactedByMe
                    ? "border-brand/40 bg-brand/15 text-content"
                    : "border-border bg-bg-raised text-content-muted hover:bg-bg-hover",
                )}
              >
                <span>{reaction.emoji}</span>
                <span>{reaction.count}</span>
              </button>
            ))}
          </div>
        )}
        <div
          className={cn(
            "mt-1 flex items-center gap-2 opacity-0 transition-opacity group-hover:opacity-100",
            isMine ? "justify-end" : "justify-start",
          )}
        >
          {!deleted && (
            <button
              type="button"
              className="text-[10px] text-content-faint hover:text-content"
              onClick={() => setReplyTarget(conversationId, message)}
            >
              {t("dm.reply")}
            </button>
          )}
          {!deleted && (
            <button
              type="button"
              className="text-[10px] text-content-faint hover:text-content"
              onClick={() => void toggleReaction(conversationId, message.id, "👍")}
            >
              👍
            </button>
          )}
          {message.deliveryState === "failed" && message.clientMessageId && (
            <Button
              size="sm"
              variant="ghost"
              className="h-auto px-1 py-0 text-[10px] text-danger"
              onClick={() => retryMessage(conversationId, message.clientMessageId!)}
            >
              {t("common.retry")}
            </Button>
          )}
          {message.deliveryState === "pending" && (
            <span className="text-[10px] text-content-faint">{t("common.sending")}</span>
          )}
        </div>
      </div>
    </div>
  );
}
