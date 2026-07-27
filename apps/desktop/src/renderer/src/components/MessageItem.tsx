import { useState } from "react";
import { useTranslation } from "react-i18next";
import { QUICK_REACTION_EMOJIS, type MessageDTO } from "@orrbit/shared";
import { Avatar } from "./ui/Avatar.js";
import { Button } from "./ui/Button.js";
import { Icon } from "./ui/Icons.js";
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
import { EmojiPickerPopover } from "./messages/EmojiPicker.js";
import { QuotationBlock } from "./dm/QuotationBlock.js";
import { ChannelRevisionModal } from "./messages/ChannelRevisionModal.js";
import { openContextMenu } from "./context-menu/ContextMenu.js";
import { openModal } from "../lib/contextMenus.js";
import type { ContextMenuEntry } from "../store/contextMenu.js";
import { textareaClass } from "../lib/fieldStyles.js";
import { cn } from "../lib/cn.js";
import { moveMessageFocus } from "../lib/focus.js";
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
  const retryMessage = useChatStore((s) => s.retryMessage);
  const cancelPendingMessage = useChatStore((s) => s.cancelPendingMessage);
  const editQueuedMessage = useChatStore((s) => s.editQueuedMessage);
  const toggleReaction = useChatStore((s) => s.toggleReaction);
  const getMemberDisplayName = useChatStore((s) => s.getMemberDisplayName);
  const selectionMode = useChatStore((s) => s.selectionMode);
  const selectedIds = useChatStore((s) => s.selectedMessageIds);
  const toggleSelected = useChatStore((s) => s.toggleSelectedMessage);
  const enterSelectionMode = useChatStore((s) => s.enterSelectionMode);
  const setQuoteTargets = useChatStore((s) => s.setQuoteTargets);
  const pinMessage = useChatStore((s) => s.pinMessage);
  const unpinMessage = useChatStore((s) => s.unpinMessage);
  const saveMessage = useChatStore((s) => s.saveMessage);
  const unsaveMessage = useChatStore((s) => s.unsaveMessage);
  const jumpToMessage = useChatStore((s) => s.jumpToMessage);
  const openForwardPicker = useChatStore((s) => s.openForwardPicker);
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
  const [showRevisions, setShowRevisions] = useState(false);
  const [reactionPickerOpen, setReactionPickerOpen] = useState(false);
  const highlighted = useMessageUiStore((s) => s.highlightMessageId === message.id);
  const selected = selectedIds.includes(message.id);

  const openAuthorProfile = (event: React.MouseEvent) => {
    openProfile(message.author.id, profileAnchorFromEvent(event));
  };

  const submitEdit = async () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== message.content) {
      if (message.clientTempId && message.deliveryState !== "sent") {
        editQueuedMessage(message.clientTempId, trimmed);
      } else {
        await editMessage(message.id, trimmed);
      }
    }
    setEditing(false);
  };

  const jumpToReferenced = () => {
    if (!message.replyTo) return;
    void jumpToMessage(message.channelId, message.replyTo.id);
    setHighlightMessageId(message.replyTo.id);
    window.setTimeout(() => setHighlightMessageId(null), 1800);
  };

  const openMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    const entries: ContextMenuEntry[] = [
      {
        type: "action",
        label: t("message.reply"),
        onClick: () => setReplyTarget(buildReplyTarget(message, authorName)),
      },
      {
        type: "action",
        label: t("message.quote"),
        onClick: () => setQuoteTargets(message.channelId, [message.id]),
      },
    ];
    if (!inThread && !message.parentId) {
      entries.push({
        type: "action",
        label: t("message.replyInThread"),
        onClick: () => void openThread(message.id),
      });
    }
    entries.push({
      type: "reactions",
      label: t("message.addReaction"),
      emojis: QUICK_REACTION_EMOJIS.map((emoji) => ({
        emoji,
        onClick: () => void toggleReaction(message.channelId, message.id, emoji),
      })),
    });
    if (isOwn && !editing) {
      entries.push({
        type: "action",
        label: t("message.edit"),
        onClick: () => {
          setDraft(message.content);
          setEditing(true);
        },
      });
    }
    entries.push({
      type: "action",
      label: t("message.forward"),
      onClick: () => {
        enterSelectionMode([message.id]);
        openForwardPicker([message.id]);
      },
    });
    entries.push({
      type: "action",
      label: message.savedByMe ? t("message.unfavorite") : t("message.favorite"),
      onClick: () =>
        void (message.savedByMe ? unsaveMessage(message.id) : saveMessage(message.id)),
    });
    entries.push({
      type: "action",
      label: message.pinnedByMe ? t("message.unpin") : t("message.pin"),
      onClick: () =>
        void (message.pinnedByMe ? unpinMessage(message.id) : pinMessage(message.id)),
    });
    entries.push({
      type: "action",
      label: t("message.copy"),
      onClick: () => void navigator.clipboard.writeText(message.content),
    });
    entries.push({
      type: "action",
      label: t("message.select"),
      onClick: () => enterSelectionMode([message.id]),
    });
    if (isOwn) {
      entries.push({ type: "separator" });
      entries.push({
        type: "action",
        label: t("message.delete"),
        danger: true,
        onClick: () =>
          openModal({ type: "confirm-delete-channel-message", messageId: message.id }),
      });
    }
    openContextMenu(event, entries);
  };

  return (
    <div
      data-message-id={message.id}
      role="article"
      tabIndex={0}
      onContextMenu={openMenu}
      onKeyDown={(event) => {
        if (moveMessageFocus(event.currentTarget, event.key)) event.preventDefault();
      }}
      className={cn(
        "group relative flex gap-3 px-3 hover:bg-bg-raised/60",
        groupStart ? "mt-4 pt-0.5 first:mt-0" : "mt-1 py-0.5",
        highlighted && "bg-brand/10 ring-1 ring-brand/30",
        selected && "bg-brand/15",
      )}
    >
      <span className="sr-only">
        {authorName}, {formatTime(message.createdAt)}
        {message.isEdited ? `, ${t("message.edited")}` : ""}
        {message.deliveryState ? `, ${message.deliveryState}` : ""}
      </span>
      {selectionMode && (
        <button
          type="button"
          className="mt-2 h-4 w-4 shrink-0 rounded border border-border"
          aria-pressed={selected}
          onClick={() => toggleSelected(message.id)}
        >
          {selected ? "✓" : ""}
        </button>
      )}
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

        {message.forward?.withAttribution && (
          <p className="mb-1 text-[10px] text-content-faint">
            {t("message.forwardedFrom", {
              name: message.forward.fromAuthorName ?? t("message.unknownUser"),
            })}
          </p>
        )}

        {message.replyTo && (
          <InlineReplyQuote replyTo={message.replyTo} onJump={jumpToReferenced} />
        )}

        <QuotationBlock
          quotations={message.quotations ?? []}
          onJump={(id) => {
            void jumpToMessage(message.channelId, id);
            setHighlightMessageId(id);
            window.setTimeout(() => setHighlightMessageId(null), 1800);
          }}
        />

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
                {t("common.save", { defaultValue: "Save" })}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                {t("common.cancel", { defaultValue: "Cancel" })}
              </Button>
            </div>
          </div>
        ) : message.type === "gif" && message.gifEmbed ? (
          <>
            <GifMessage gif={message.gifEmbed} autoplay={gifAutoplay} />
            {isOwn && message.deliveryState === "sending" && (
              <div className="mt-0.5 flex items-center gap-2 text-xs text-content-faint">
                <span>{t("message.sending")}</span>
                {message.clientTempId && (
                  <button
                    type="button"
                    className="hover:text-danger"
                    onClick={() => cancelPendingMessage(message.clientTempId!)}
                  >
                    {t("common.cancel")}
                  </button>
                )}
              </div>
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
                <button
                  type="button"
                  className="ml-1 text-xs text-content-faint underline-offset-2 hover:underline"
                  onClick={() => setShowRevisions(true)}
                >
                  ({t("message.edited")})
                </button>
              )}
            </p>
            {(message.attachments?.length ?? 0) > 0 && (
              <DmMediaAttachments
                attachments={message.attachments}
                temporary={message.temporary}
              />
            )}
            {isOwn && message.deliveryState === "sending" && (
              <p className="mt-0.5 text-xs text-content-faint">{t("message.sending")}</p>
            )}
            {isOwn && message.deliveryState === "failed" && (
              <div className="mt-1 flex items-center gap-2">
                <span className="text-xs text-danger">{t("message.failedToSend")}</span>
                {message.clientTempId && (
                  <>
                    <button
                      type="button"
                      onClick={() => retryMessage(message.channelId, message.clientTempId!)}
                      className="text-xs font-medium text-brand hover:underline"
                    >
                      {t("message.retry")}
                    </button>
                    <button
                      type="button"
                      onClick={() => cancelPendingMessage(message.clientTempId!)}
                      className="text-xs text-content-faint hover:text-danger"
                    >
                      {t("common.cancel")}
                    </button>
                  </>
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

      {!selectionMode && (
        <div className="absolute right-3 top-0 hidden gap-1 rounded-md border border-border bg-bg-panel p-0.5 group-hover:flex">
          <EmojiPickerPopover
            open={reactionPickerOpen}
            onClose={() => setReactionPickerOpen(false)}
            mode="react"
            onSelect={(emoji) => {
              void toggleReaction(message.channelId, message.id, emoji);
              setReactionPickerOpen(false);
            }}
          >
            <button
              type="button"
              onClick={() => setReactionPickerOpen((open) => !open)}
              className="rounded px-2 py-1 text-content-muted hover:bg-bg-hover hover:text-content"
              aria-label={t("message.addReaction")}
              title={t("message.addReaction")}
            >
              <Icon name="smile" size={14} />
            </button>
          </EmojiPickerPopover>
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
        </div>
      )}

      {showRevisions && (
        <ChannelRevisionModal messageId={message.id} onClose={() => setShowRevisions(false)} />
      )}
    </div>
  );
}
