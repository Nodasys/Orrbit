import { type DmMessageDTO, QUICK_REACTION_EMOJIS } from "@orrbit/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { copyToClipboard } from "../../lib/clipboard.js";
import { cn } from "../../lib/cn.js";
import { openModal } from "../../lib/contextMenus.js";
import { localizeDmSystemMessage } from "../../lib/dm-group-helpers.js";
import { moveMessageFocus } from "../../lib/focus.js";
import { useAuthStore } from "../../store/auth.js";
import type { ContextMenuEntry } from "../../store/contextMenu.js";
import { useDmStore } from "../../store/dm.js";
import { useMessageUiStore } from "../../store/messageUi.js";
import { useReactionPickerStore } from "../../store/reactionPicker.js";
import { openContextMenu } from "../context-menu/ContextMenu.js";
import { DmMediaAttachments } from "../media/DmMediaAttachments.js";
import { MessageActionToolbar } from "../messages/MessageActionToolbar.js";
import { MessageContent } from "../messages/MessageContent.js";
import { MessageReactions } from "../messages/MessageReactions.js";
import { ProfileTrigger } from "../profile/ProfileTrigger.js";
import { Avatar } from "../ui/Avatar.js";
import { Button } from "../ui/Button.js";
import { DmRevisionModal } from "./DmRevisionModal.js";
import { QuotationBlock } from "./QuotationBlock.js";

export function DmMessageItem({
  message,
  conversationId,
  inThread,
  compact = false,
}: {
  message: DmMessageDTO;
  conversationId: string;
  inThread?: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const setReplyTarget = useDmStore((s) => s.setReplyTarget);
  const toggleReaction = useDmStore((s) => s.toggleReaction);
  const retryMessage = useDmStore((s) => s.retryMessage);
  const cancelPendingMessage = useDmStore((s) => s.cancelPendingMessage);
  const editQueuedMessage = useDmStore((s) => s.editQueuedMessage);
  const editMessage = useDmStore((s) => s.editMessage);
  const startEdit = useDmStore((s) => s.startEditingMessage);
  const editingMessageId = useDmStore((s) => s.editingMessageId);
  const selectionMode = useDmStore((s) => s.selectionMode);
  const selectedIds = useDmStore((s) => s.selectedMessageIds);
  const toggleSelected = useDmStore((s) => s.toggleSelectedMessage);
  const enterSelectionMode = useDmStore((s) => s.enterSelectionMode);
  const pinMessage = useDmStore((s) => s.pinMessage);
  const unpinMessage = useDmStore((s) => s.unpinMessage);
  const saveMessage = useDmStore((s) => s.saveMessage);
  const unsaveMessage = useDmStore((s) => s.unsaveMessage);
  const openThread = useDmStore((s) => s.openThread);
  const jumpToMessage = useDmStore((s) => s.jumpToMessage);
  const capabilities = useDmStore((s) => s.capabilities);
  const setHighlightMessageId = useMessageUiStore((s) => s.setHighlightMessageId);
  const highlighted = useMessageUiStore((s) => s.highlightMessageId === message.id);
  const [showRevisions, setShowRevisions] = useState(false);
  const [editDraft, setEditDraft] = useState(message.content);
  const [editConflict, setEditConflict] = useState(false);
  const reactionTarget = useReactionPickerStore((s) => s.target);

  const isMine = message.senderId === currentUserId;
  const senderName =
    message.sender?.nickname ||
    message.sender?.displayName ||
    message.sender?.username ||
    t("dm.unknownUser");
  const selected = selectedIds.includes(message.id);
  const editing = editingMessageId === message.id;

  if (message.type === "system") {
    return (
      <div className="flex justify-center py-1.5">
        <p className="max-w-md text-center text-[11px] text-content-faint">
          {localizeDmSystemMessage(message, t)}
        </p>
      </div>
    );
  }

  if (message.hiddenForMe) return null;

  const deleted = Boolean(message.deletedAt);

  const openMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    if (deleted) return;
    const entries: ContextMenuEntry[] = [
      {
        type: "action",
        label: t("dm.reply"),
        onClick: () => setReplyTarget(conversationId, message),
      },
      {
        type: "action",
        label: t("dm.quote"),
        onClick: () => {
          useDmStore.getState().setQuoteTargets(conversationId, [message.id]);
        },
      },
    ];
    if (capabilities?.threadsEnabled !== false && !inThread && !message.parentId) {
      entries.push({
        type: "action",
        label: t("dm.thread"),
        onClick: () => void openThread(message.id),
      });
    }
    entries.push({
      type: "reactions",
      label: t("message.addReaction"),
      emojis: QUICK_REACTION_EMOJIS.map((emoji) => ({
        emoji,
        onClick: () => void toggleReaction(conversationId, message.id, emoji),
      })),
    });
    if (isMine && capabilities?.editingEnabled !== false) {
      entries.push({
        type: "action",
        label: t("dm.edit"),
        onClick: () => {
          setEditDraft(message.content);
          startEdit(message.id);
        },
      });
    }
    entries.push({
      type: "action",
      label: t("dm.forward"),
      onClick: () => {
        enterSelectionMode([message.id]);
        useDmStore.getState().openForwardPicker([message.id]);
      },
    });
    entries.push({
      type: "action",
      label: message.savedByMe ? t("dm.unfavorite") : t("dm.favorite"),
      onClick: () => void (message.savedByMe ? unsaveMessage(message.id) : saveMessage(message.id)),
    });
    entries.push({
      type: "action",
      label: message.pinnedByMe ? t("dm.unpin") : t("dm.pin"),
      onClick: () => void (message.pinnedByMe ? unpinMessage(message.id) : pinMessage(message.id)),
    });
    entries.push({
      type: "action",
      label: t("dm.copy"),
      onClick: () => void copyToClipboard(message.content),
    });
    entries.push({
      type: "action",
      label: t("dm.select"),
      onClick: () => enterSelectionMode([message.id]),
    });
    if (isMine) {
      entries.push({ type: "separator" });
      entries.push({
        type: "action",
        label: t("dm.deleteForEveryone"),
        danger: true,
        onClick: () =>
          openModal({
            type: "confirm-delete-dm-message",
            messageId: message.id,
            forEveryone: true,
          }),
      });
    }
    entries.push({
      type: "action",
      label: t("dm.deleteForMe"),
      danger: true,
      onClick: () =>
        openModal({
          type: "confirm-delete-dm-message",
          messageId: message.id,
          forEveryone: false,
        }),
    });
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
        "group relative mx-2 flex gap-3 rounded-lg px-3 transition-colors duration-100 hover:bg-bg-raised/70",
        compact ? "mt-1 py-0.5" : "mt-4 pt-0.5 first:mt-0",
        highlighted && "rounded-md bg-brand/10",
        selected && "rounded-md bg-brand/15",
      )}
    >
      <span className="sr-only">
        {senderName}, {new Date(message.createdAt).toLocaleString()}
        {message.editedAt ? `, ${t("message.edited", { defaultValue: "edited" })}` : ""}
        {message.deliveryState ? `, ${message.deliveryState}` : ""}
      </span>
      {selectionMode && (
        <button
          type="button"
          className="mt-1 h-4 w-4 shrink-0 rounded border border-border"
          aria-pressed={selected}
          onClick={() => toggleSelected(message.id)}
        >
          {selected ? "✓" : ""}
        </button>
      )}
      <div className="w-9 shrink-0">
        {compact ? (
          <time
            dateTime={message.createdAt}
            className="block pt-1 text-[10px] leading-5 text-content-faint opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
          >
            {new Date(message.createdAt).toLocaleTimeString(undefined, {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </time>
        ) : (
          <ProfileTrigger
            userId={message.senderId}
            aria-label={t("profile.openUser", { name: senderName, defaultValue: "View {{name}}" })}
            className="rounded-full"
          >
            <Avatar name={senderName} avatarUrl={message.sender?.avatarUrl} size={36} />
          </ProfileTrigger>
        )}
      </div>
      <div className="min-w-0 flex-1">
        {!compact && (
          <p className="mb-0.5 flex items-baseline gap-2">
            <ProfileTrigger
              userId={message.senderId}
              aria-label={t("profile.openUser", {
                name: senderName,
                defaultValue: "View {{name}}",
              })}
              className="text-xs font-semibold text-content hover:underline"
            >
              {senderName}
            </ProfileTrigger>
            <time
              dateTime={message.createdAt}
              className="text-[10px] font-normal text-content-faint"
            >
              {new Date(message.createdAt).toLocaleString(undefined, {
                hour: "2-digit",
                minute: "2-digit",
                month: "short",
                day: "numeric",
              })}
            </time>
          </p>
        )}
        {message.forward && message.forward.withAttribution && (
          <p className="mb-1 text-[10px] text-content-faint">
            {t("dm.forwardedFrom", {
              name: message.forward.fromSenderName ?? t("dm.unknownUser"),
            })}
          </p>
        )}
        {message.replyTo && (
          <button
            type="button"
            className="mb-1 w-full rounded-md border-l-2 border-brand/60 bg-bg-raised/70 px-2 py-1 text-left"
            onClick={() => {
              void jumpToMessage(conversationId, message.replyTo!.id);
              setHighlightMessageId(message.replyTo!.id);
              window.setTimeout(() => setHighlightMessageId(null), 1800);
            }}
          >
            <p className="text-[10px] text-content-faint">
              {t("dm.replyingTo", { author: message.replyTo.senderName })}
            </p>
            <p className="truncate text-[11px] text-content-muted">
              {message.replyTo.unavailable ? t("dm.messageUnavailable") : message.replyTo.content}
            </p>
          </button>
        )}
        <QuotationBlock
          quotations={message.quotations ?? []}
          invert={false}
          onJump={(id) => {
            void jumpToMessage(conversationId, id);
            setHighlightMessageId(id);
            window.setTimeout(() => setHighlightMessageId(null), 1800);
          }}
        />
        <div className={cn("text-sm leading-5 text-content", deleted && "italic opacity-70")}>
          {editing ? (
            <div className="space-y-2">
              <textarea
                className="w-full rounded border border-white/30 bg-transparent p-1 text-sm"
                value={editDraft}
                onChange={(e) => {
                  setEditConflict(false);
                  setEditDraft(e.target.value);
                }}
                rows={3}
              />
              {editConflict && (
                <p className="text-xs text-warning" role="alert">
                  {t("dm.editConflict", {
                    defaultValue: "This message was changed on another device.",
                  })}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {!editConflict ? (
                  <>
                    <Button
                      size="sm"
                      onClick={() => {
                        if (message.clientMessageId && message.deliveryState !== "sent") {
                          editQueuedMessage(message.clientMessageId, editDraft);
                          startEdit(null);
                          return;
                        }
                        void editMessage(message.id, editDraft).then((result) => {
                          if (result === "ok") startEdit(null);
                          else if (result === "conflict") setEditConflict(true);
                        });
                      }}
                    >
                      {t("common.save", { defaultValue: "Save" })}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditConflict(false);
                        startEdit(null);
                      }}
                    >
                      {t("common.cancel", { defaultValue: "Cancel" })}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      size="sm"
                      onClick={() => {
                        void jumpToMessage(conversationId, message.id).then(() => {
                          const latest = useDmStore
                            .getState()
                            .messagesByConversation[conversationId]?.find(
                              (item) => item.id === message.id,
                            );
                          setEditDraft(latest?.content ?? message.content);
                          setEditConflict(false);
                        });
                      }}
                    >
                      {t("dm.reloadLatest", { defaultValue: "Reload latest" })}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        void copyToClipboard(editDraft);
                      }}
                    >
                      {t("dm.copyMyEdit", { defaultValue: "Copy my edit" })}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        void jumpToMessage(conversationId, message.id).then(() => {
                          const latest = useDmStore
                            .getState()
                            .messagesByConversation[conversationId]?.find(
                              (item) => item.id === message.id,
                            );
                          setEditDraft(latest?.content ?? message.content);
                          setEditConflict(false);
                        });
                      }}
                    >
                      {t("dm.editAgain", { defaultValue: "Edit again" })}
                    </Button>
                  </>
                )}
              </div>
            </div>
          ) : deleted ? (
            t("dm.messageDeleted")
          ) : (
            <>
              {message.content ? (
                <MessageContent content={message.content} currentUserId={currentUserId} />
              ) : null}
              {!deleted && message.attachments?.length > 0 && (
                <DmMediaAttachments
                  attachments={message.attachments}
                  invert={false}
                  temporary={message.temporary}
                />
              )}
              {message.editedAt && (
                <button
                  type="button"
                  className={cn(
                    "ml-2 text-[10px] underline-offset-2 hover:underline",
                    "text-content-faint",
                  )}
                  onClick={() => setShowRevisions(true)}
                >
                  {t("dm.edited")}
                </button>
              )}
            </>
          )}
        </div>
        {!inThread && message.thread && message.thread.replyCount > 0 && (
          <button
            type="button"
            className="mt-1 text-[11px] font-medium text-brand"
            onClick={() => void openThread(message.id)}
          >
            {t("dm.threadReplies", { count: message.thread.replyCount })}
          </button>
        )}
        {message.reactions.length > 0 && (
          <MessageReactions
            reactions={message.reactions.map((reaction) => ({
              emoji: reaction.emoji,
              emojiUnified: reaction.emojiUnified,
              count: reaction.count,
              reactedByCurrentUser: reaction.reactedByMe,
            }))}
            onToggle={(emoji) => void toggleReaction(conversationId, message.id, emoji)}
          />
        )}
        {(message.deliveryState === "failed" || message.deliveryState === "pending") && (
          <div className="mt-1 flex items-center gap-2">
            {message.deliveryState === "failed" && message.clientMessageId && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-auto px-1 py-0 text-[10px] text-danger"
                  onClick={() => retryMessage(conversationId, message.clientMessageId!)}
                >
                  {t("common.retry")}
                </Button>
                <button
                  type="button"
                  className="text-[10px] text-content-faint hover:text-danger"
                  onClick={() => cancelPendingMessage(message.clientMessageId!)}
                >
                  {t("common.cancel")}
                </button>
              </>
            )}
            {message.deliveryState === "pending" && (
              <>
                <span className="text-[10px] text-content-faint">{t("common.sending")}</span>
                {message.clientMessageId && (
                  <button
                    type="button"
                    className="text-[10px] text-content-faint hover:text-danger"
                    onClick={() => cancelPendingMessage(message.clientMessageId!)}
                  >
                    {t("common.cancel")}
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {!selectionMode && !deleted && (
        <MessageActionToolbar
          kind="dm"
          conversationId={conversationId}
          messageId={message.id}
          forceVisible={
            reactionTarget?.kind === "dm" &&
            reactionTarget.messageId === message.id &&
            reactionTarget.conversationId === conversationId
          }
          onReply={() => setReplyTarget(conversationId, message)}
          onThread={
            capabilities?.threadsEnabled !== false && !inThread && !message.parentId
              ? () => void openThread(message.id)
              : undefined
          }
          onMore={openMenu}
        />
      )}
      {showRevisions && (
        <DmRevisionModal messageId={message.id} onClose={() => setShowRevisions(false)} />
      )}
    </div>
  );
}
