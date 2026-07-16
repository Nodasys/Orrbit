import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { MessageDTO } from "@orrbit/shared";
import { Avatar } from "./ui/Avatar.js";
import { Button } from "./ui/Button.js";
import { useChatStore } from "../store/chat.js";
import { useAuthStore } from "../store/auth.js";
import { useUserProfileStore, profileAnchorFromEvent } from "../store/userProfile.js";
import { useMessageUiStore, buildReplyTarget } from "../store/messageUi.js";
import { useThreadStore } from "../store/thread.js";
import { MessageContent } from "./messages/MessageContent.js";
import { DmMediaAttachments } from "./media/DmMediaAttachments.js";
import { GifMessage } from "./messages/GifMessage.js";
import { MessageLinkPreviews } from "./messages/MessageLinkPreviews.js";
import { InlineReplyQuote } from "./messages/InlineReplyQuote.js";
import { ThreadSummary } from "./messages/ThreadSummary.js";
import { MessageReactions } from "./messages/MessageReactions.js";
import { textareaClass } from "../lib/fieldStyles.js";
import { cn } from "../lib/cn.js";
import { useSettingsStore } from "../store/settings.js";

interface MessageItemProps {
  message: MessageDTO;
  showHeader: boolean;
  isOwn: boolean;
  groupStart: boolean;
  inThread?: boolean;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function MessageItem({
  message,
  showHeader,
  isOwn,
  groupStart,
  inThread = false,
}: MessageItemProps) {
  const { t } = useTranslation();
  const editMessage = useChatStore((s) => s.editMessage);
  const deleteMessage = useChatStore((s) => s.deleteMessage);
  const retryMessage = useChatStore((s) => s.retryMessage);
  const toggleReaction = useChatStore((s) => s.toggleReaction);
  const getMemberDisplayName = useChatStore((s) => s.getMemberDisplayName);
  const openProfile = useUserProfileStore((s) => s.openProfile);
  const setReplyTarget = useMessageUiStore((s) => s.setReplyTarget);
  const setHighlightMessageId = useMessageUiStore((s) => s.setHighlightMessageId);
  const openThread = useThreadStore((s) => s.openThread);
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);
  const linkPreviewsEnabled = useSettingsStore(
    (s) => s.preferenceDocument.textMedia.linkPreviews,
  );
  const gifAutoplay = useSettingsStore((s) => s.preferenceDocument.textMedia.gifAutoplay);
  const authorName = getMemberDisplayName(message.author.id, message.author.displayName);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const highlighted = useMessageUiStore((s) => s.highlightMessageId === message.id);

  const openAuthorProfile = (event: React.MouseEvent) => {
    openProfile(message.author.id, profileAnchorFromEvent(event));
  };

  const submitEdit = async () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== message.content) {
      await editMessage(message.id, trimmed);
    }
    setEditing(false);
  };

  const jumpToReferenced = () => {
    if (!message.replyTo) return;
    setHighlightMessageId(message.replyTo.id);
    document
      .querySelector(`[data-message-id="${message.replyTo.id}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => setHighlightMessageId(null), 1800);
  };

  return (
    <div
      data-message-id={message.id}
      className={cn(
        "group relative flex gap-3 px-3 hover:bg-bg-raised/60",
        groupStart ? "mt-4 pt-0.5 first:mt-0" : "mt-1 py-0.5",
        highlighted && "bg-brand/10 ring-1 ring-brand/30",
      )}
    >
      <div className="w-9 shrink-0">
        {showHeader ? (
          <button type="button" onClick={openAuthorProfile} className="rounded-full">
            <Avatar name={authorName} avatarUrl={message.author.avatarUrl} size={36} />
          </button>
        ) : (
          <span className="hidden pt-1 text-[10px] leading-5 text-content-faint group-hover:block">
            {formatTime(message.createdAt)}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        {showHeader && (
          <div className="mb-0.5 flex items-baseline gap-2">
            <button
              type="button"
              onClick={openAuthorProfile}
              className="text-sm font-semibold text-content hover:underline"
            >
              {authorName}
            </button>
            <span className="text-xs text-content-faint">{formatTime(message.createdAt)}</span>
          </div>
        )}

        {message.replyTo && (
          <InlineReplyQuote replyTo={message.replyTo} onJump={jumpToReferenced} />
        )}

        {editing ? (
          <div className="mt-1 flex flex-col gap-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={2}
              autoFocus
              className={textareaClass}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void submitEdit();
                }
                if (e.key === "Escape") setEditing(false);
              }}
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void submitEdit()}>
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : message.type === "gif" && message.gifEmbed ? (
          <>
            <GifMessage gif={message.gifEmbed} autoplay={gifAutoplay} />
            {isOwn && message.deliveryState === "sending" && (
              <p className="mt-0.5 text-xs text-content-faint">{t("message.sending")}</p>
            )}
          </>
        ) : (
          <>
            <p
              className={cn(
                "whitespace-pre-wrap break-words text-sm leading-relaxed text-content-muted",
                message.deliveryState === "failed" && "opacity-70",
              )}
            >
              {message.content ? (
                <MessageContent
                  content={message.content}
                  mentions={message.mentions}
                  channelReferences={message.channelReferences}
                  currentUserId={currentUserId}
                />
              ) : null}
              {message.isEdited && (
                <span className="ml-1 text-xs text-content-faint">(edited)</span>
              )}
            </p>
            {(message.attachments?.length ?? 0) > 0 && (
              <DmMediaAttachments attachments={message.attachments} />
            )}
            {isOwn && message.deliveryState === "sending" && (
              <p className="mt-0.5 text-xs text-content-faint">{t("message.sending")}</p>
            )}
            {isOwn && message.deliveryState === "failed" && (
              <div className="mt-1 flex items-center gap-2">
                <span className="text-xs text-danger">{t("message.failedToSend")}</span>
                {message.clientTempId && (
                  <button
                    type="button"
                    onClick={() => retryMessage(message.channelId, message.clientTempId!)}
                    className="text-xs font-medium text-brand hover:underline"
                  >
                    {t("message.retry")}
                  </button>
                )}
              </div>
            )}
            <MessageLinkPreviews
              messageId={message.id}
              content={message.content}
              previews={message.linkPreviews}
              enabled={linkPreviewsEnabled}
            />
          </>
        )}

        <MessageReactions
          reactions={message.reactions}
          onToggle={(emoji) => void toggleReaction(message.channelId, message.id, emoji)}
        />

        {!inThread && message.thread && (
          <ThreadSummary
            summary={message.thread}
            onOpen={() => void openThread(message.id)}
          />
        )}
      </div>

      <div className="absolute right-3 top-0 hidden gap-1 rounded-md border border-border bg-bg-panel p-0.5 group-hover:flex">
        <button
          type="button"
          onClick={() => void toggleReaction(message.channelId, message.id, "👍")}
          className="rounded px-2 py-1 text-xs text-content-muted hover:bg-bg-hover hover:text-content"
        >
          👍
        </button>
        {!inThread && (
          <>
            <button
              type="button"
              onClick={() => setReplyTarget(buildReplyTarget(message, authorName))}
              className="rounded px-2 py-1 text-xs text-content-muted hover:bg-bg-hover hover:text-content"
            >
              {t("message.reply")}
            </button>
            <button
              type="button"
              onClick={() => void openThread(message.id)}
              className="rounded px-2 py-1 text-xs text-content-muted hover:bg-bg-hover hover:text-content"
            >
              {t("message.replyInThread")}
            </button>
          </>
        )}
        {isOwn && !editing && (
          <>
            <button
              onClick={() => {
                setDraft(message.content);
                setEditing(true);
              }}
              className="rounded px-2 py-1 text-xs text-content-muted hover:bg-bg-hover hover:text-content"
            >
              Edit
            </button>
            <button
              onClick={() => void deleteMessage(message.id)}
              className="rounded px-2 py-1 text-xs text-danger hover:bg-danger/10"
            >
              Delete
            </button>
          </>
        )}
      </div>
    </div>
  );
}
