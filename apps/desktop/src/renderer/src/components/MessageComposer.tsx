import type {
  ComposerCapabilitiesDTO,
  GifItemDTO,
  MessageDTO,
  TemporaryPolicyInput,
  WorkspaceGifSettingsDTO,
} from "@orrbit/shared";
import { isBlankMessageContent, LIMITS, previewText } from "@orrbit/shared";
import { useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import type { OfflineAttachmentPlaceholder } from "../../../preload/bridge-types.js";
import { useComposerAttachments } from "../hooks/useComposerAttachments.js";
import { api } from "../lib/api.js";
import { filesFromClipboard, shouldHandlePasteAsFiles } from "../lib/clipboard-files.js";
import { cn } from "../lib/cn.js";
import { canSendMessages } from "../lib/connection-send-policy.js";
import { composerShellClass } from "../lib/fieldStyles.js";
import { filesFromDataTransfer, isFileDrag } from "../lib/file-drag.js";
import { offlineAccountId } from "../lib/offline-account.js";
import { outbox } from "../lib/outbox.js";
import { socketManager } from "../lib/socket.js";
import { useAuthStore } from "../store/auth.js";
import { useChatStore } from "../store/chat.js";
import { useConnectionStore } from "../store/connection.js";
import { useMessageUiStore } from "../store/messageUi.js";
import { useThreadStore } from "../store/thread.js";
import { ComposerAttachmentTray } from "./composer/ComposerAttachmentTray.js";
import {
  ComposerBanner,
  ComposerCharCount,
  ComposerChip,
  ComposerSendButton,
  ComposerToolButton,
} from "./composer/ComposerChrome.js";
import {
  ComposerMenuHeader,
  ComposerMoreItem,
  ComposerMoreMenu,
} from "./composer/ComposerMoreMenu.js";
import { DropOverlay } from "./composer/DropOverlay.js";
import { ScheduledMessagesBar } from "./composer/ScheduledMessagesBar.js";
import { formatScheduledAt, ScheduleMessagePanel } from "./composer/ScheduleMessagePanel.js";
import { TemporaryMessagePanel, temporaryLabel } from "./composer/TemporaryMessagePanel.js";
import { VoiceRecorder } from "./composer/VoiceRecorder.js";
import { EmojiPickerPopover } from "./messages/EmojiPicker.js";
import { GifPicker } from "./messages/GifMessage.js";
import { MentionComposer, type MentionComposerHandle } from "./messages/MentionComposer.js";
import { Icon } from "./ui/Icons.js";

const EMPTY_QUOTE_IDS: string[] = [];
const EMPTY_MESSAGES: MessageDTO[] = [];

type MoreView = "root" | "schedule" | "temporary";

export function MessageComposer({
  channelId,
  channelName,
  threadRootMessageId,
  disabled = false,
  compact = false,
  incomingFiles,
  onIncomingFilesConsumed,
}: {
  channelId: string;
  channelName: string;
  threadRootMessageId?: string;
  disabled?: boolean;
  compact?: boolean;
  incomingFiles?: File[] | null;
  onIncomingFilesConsumed?: () => void;
}) {
  const { t } = useTranslation();
  const sendMessage = useChatStore((s) => s.sendMessage);
  const sendGifMessage = useChatStore((s) => s.sendGifMessage);
  const sendThreadReply = useThreadStore((s) => s.sendThreadReply);
  const quoteIds = useChatStore((s) => s.quoteIdsByChannel[channelId] ?? EMPTY_QUOTE_IDS);
  const setQuoteTargets = useChatStore((s) => s.setQuoteTargets);
  const clearQuoteTargets = useChatStore((s) => s.clearQuoteTargets);
  const messages = useChatStore((s) => s.messagesByChannel[channelId] ?? EMPTY_MESSAGES);
  const replyTarget = useMessageUiStore((s) => s.replyTarget);
  const setReplyTarget = useMessageUiStore((s) => s.setReplyTarget);
  const activeWorkspaceId = useChatStore((s) => s.activeWorkspaceId);
  const members = useChatStore((s) => s.workspaceMembers);
  const channels = useChatStore((s) => s.channels);
  const connectionPhase = useConnectionStore((s) => s.phase);
  const apiReachable = useConnectionStore((s) => s.apiReachable);
  const accountId = useAuthStore((s) => (s.user ? offlineAccountId(s.user.id) : null));
  const canSend = canSendMessages(connectionPhase, apiReachable);
  const composerBlocked = disabled;
  const attachmentsBlocked = disabled || !canSend;
  const showWaitingHint = !canSend && connectionPhase !== "initializing";

  const [value, setValue] = useState("");
  const [capabilities, setCapabilities] = useState<ComposerCapabilitiesDTO | null>(null);
  const [gifOpen, setGifOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreView, setMoreView] = useState<MoreView>("root");
  const [recentEmojis, setRecentEmojis] = useState<string[]>([]);
  const [gifSettings, setGifSettings] = useState<WorkspaceGifSettingsDTO | null>(null);
  const [scheduleFor, setScheduleFor] = useState<string | null>(null);
  const [scheduleTz, setScheduleTz] = useState<string>("");
  const [temporary, setTemporary] = useState<TemporaryPolicyInput | null>(null);
  const [deferredFiles, setDeferredFiles] = useState<OfflineAttachmentPlaceholder[]>([]);
  const typingRef = useRef(false);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composerRef = useRef<MentionComposerHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragOver, setDragOver] = useState(false);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextDraftSave = useRef(false);
  /** The draft save waiting for typing to pause, so leaving can still send it. */
  const pendingDraftSave = useRef<(() => void) | null>(null);

  const draftKey = threadRootMessageId ?? "main";
  const attachments = useComposerAttachments(
    { channelId },
    { blocked: attachmentsBlocked, capabilities },
  );

  const gifsEnabled = gifSettings?.gifsEnabled !== false && gifSettings?.provider !== "disabled";
  const activeReply =
    !threadRootMessageId && replyTarget?.channelId === channelId ? replyTarget : null;

  const handleFiles = async (files: File[]) => {
    if (!files.length) return;
    if (canSend) {
      await attachments.uploadFiles(files);
      return;
    }
    if (!accountId) return;
    const available = files.slice(0, Math.max(0, 10 - deferredFiles.length));
    for (const file of available) {
      const staged = await window.orrbit.offline.stageFile(accountId, file);
      setDeferredFiles((current) => [...current, staged]);
    }
  };

  useEffect(() => {
    void api.getComposerCapabilities().then((r) => setCapabilities(r.capabilities));
  }, []);

  const stopTyping = () => {
    if (typingRef.current) {
      typingRef.current = false;
      if (threadRootMessageId) {
        socketManager.threadTypingStop(channelId, threadRootMessageId);
      } else {
        socketManager.typingStop(channelId);
      }
    }
    if (stopTimer.current) {
      clearTimeout(stopTimer.current);
      stopTimer.current = null;
    }
  };

  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  useEffect(() => {
    setValue("");
    setScheduleFor(null);
    setTemporary(null);
    setVoiceOpen(false);
    stopTyping();
    if (accountId) {
      void window.orrbit.offline.load(accountId).then((state) => {
        const local = state.drafts.find((item) => item.key === `channel:${channelId}:${draftKey}`);
        if (
          local &&
          (local.content ||
            local.replyToMessageId ||
            local.scheduledFor ||
            (local.quotedMessageIds?.length ?? 0) > 0 ||
            (local.attachmentPlaceholders?.length ?? 0) > 0) &&
          !state.outbox.some(
            (item) =>
              item.kind === "channel" &&
              item.targetId === channelId &&
              item.payload.content === local.content &&
              item.state !== "cancelled",
          )
        ) {
          setValue(local.content);
          setScheduleFor(local.scheduledFor ?? null);
          setScheduleTz(local.scheduleTimezone ?? "");
          setQuoteTargets(channelId, local.quotedMessageIds ?? []);
          if (local.replyToMessageId && !threadRootMessageId) {
            const reply = messagesRef.current.find((item) => item.id === local.replyToMessageId);
            setReplyTarget(
              reply
                ? {
                    messageId: reply.id,
                    channelId: reply.channelId,
                    authorName: reply.author.displayName,
                    excerpt: previewText(reply.content).replace(/\s+/g, " ").trim().slice(0, 120),
                    type: reply.type,
                    deleted: false,
                  }
                : {
                    messageId: local.replyToMessageId,
                    channelId,
                    authorName: "Message",
                    excerpt: "Reply context",
                    type: "text",
                    deleted: false,
                  },
            );
          }
          const ids = new Set(local.attachmentPlaceholders?.map((item) => item.id) ?? []);
          setDeferredFiles(state.attachments.filter((item) => ids.has(item.id)));
        }
      });
    }
    void api
      .getChannelDraft(channelId, draftKey)
      .then((r) => {
        if (r.draft?.content) {
          setValue((current) => current || r.draft!.content);
        }
      })
      .catch(() => undefined);
  }, [accountId, channelId, draftKey]);

  useEffect(() => {
    if (!activeWorkspaceId) {
      setGifSettings(null);
      return;
    }
    void api
      .getWorkspaceGifSettings(activeWorkspaceId)
      .then((result) => setGifSettings(result.settings));
    void api
      .getUserEmojiUsage()
      .then((result) => setRecentEmojis(result.usage.map((item) => item.emoji)));
  }, [activeWorkspaceId]);

  useEffect(() => {
    if (!incomingFiles?.length) return;
    const batch = incomingFiles;
    onIncomingFilesConsumed?.();
    if (capabilities?.dragDropUploadsEnabled !== false) {
      void handleFiles(batch);
    }
  }, [incomingFiles, onIncomingFilesConsumed, handleFiles, capabilities?.dragDropUploadsEnabled]);

  useEffect(() => {
    if (skipNextDraftSave.current) {
      skipNextDraftSave.current = false;
      // Just sent or loaded: an older save still waiting must not bring text back.
      if (draftTimer.current) clearTimeout(draftTimer.current);
      draftTimer.current = null;
      pendingDraftSave.current = null;
      return;
    }
    if (draftTimer.current) clearTimeout(draftTimer.current);
    const save = () => {
      draftTimer.current = null;
      pendingDraftSave.current = null;
      if (accountId) {
        void window.orrbit.offline.putDraft({
          key: `channel:${channelId}:${draftKey}`,
          accountId,
          kind: "channel",
          targetId: channelId,
          workspaceId: activeWorkspaceId,
          threadId: threadRootMessageId ?? null,
          content: value,
          replyToMessageId: activeReply?.messageId ?? null,
          quotedMessageIds: quoteIds,
          attachmentPlaceholders: deferredFiles.map((file) => ({
            id: file.id,
            name: file.name,
            size: file.size,
            type: file.type,
            missing: file.missing,
          })),
          scheduledFor: scheduleFor,
          scheduleTimezone: scheduleTz || null,
          updatedAt: new Date().toISOString(),
        });
      }
      void api
        .putChannelDraft(channelId, {
          draftKey,
          content: value,
          replyToMessageId: activeReply?.messageId ?? null,
        })
        .catch(() => undefined);
    };
    // Saved once typing pauses — not on every keystroke (which wrote to disk and
    // to the server each time).
    pendingDraftSave.current = save;
    draftTimer.current = setTimeout(save, 600);
  }, [
    value,
    accountId,
    activeWorkspaceId,
    channelId,
    draftKey,
    threadRootMessageId,
    activeReply?.messageId,
    quoteIds,
    deferredFiles,
    scheduleFor,
    scheduleTz,
  ]);

  // Leaving this conversation, closing the app or going to sleep: save at once.
  useEffect(() => {
    const flush = () => {
      if (draftTimer.current) clearTimeout(draftTimer.current);
      pendingDraftSave.current?.();
    };
    window.addEventListener("beforeunload", flush);
    window.addEventListener("orrbit:flush-drafts", flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      window.removeEventListener("orrbit:flush-drafts", flush);
      flush();
    };
  }, [channelId, draftKey]);

  const startTyping = () => {
    if (!typingRef.current) {
      typingRef.current = true;
      if (threadRootMessageId) {
        socketManager.threadTypingStart(channelId, threadRootMessageId);
      } else {
        socketManager.typingStart(channelId);
      }
    }
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = setTimeout(stopTyping, 2500);
  };

  const submit = (payload: {
    content: string;
    mentionedUserIds: string[];
    mentionedChannelIds: string[];
  }) => {
    const trimmed = payload.content.trim();
    if (
      isBlankMessageContent(trimmed) &&
      attachments.readyAttachments.length === 0 &&
      deferredFiles.length === 0
    )
      return;
    if (composerBlocked || attachments.hasUploading) return;
    if (attachments.hasFailed) return;
    // Over the limit: the counter turns red instead of silently cutting the message.
    if (trimmed.length > LIMITS.MESSAGE_MAX_LENGTH) return;

    if (scheduleFor && capabilities?.scheduledMessagesEnabled) {
      if (!canSend || deferredFiles.length > 0) return;
      void api
        .createScheduledMessage({
          channelId,
          content: isBlankMessageContent(trimmed)
            ? ""
            : trimmed.slice(0, LIMITS.MESSAGE_MAX_LENGTH),
          parentId: threadRootMessageId ?? null,
          replyToMessageId: activeReply?.messageId ?? null,
          quotedMessageIds: quoteIds,
          mentionedUserIds: payload.mentionedUserIds,
          mentionedChannelIds: payload.mentionedChannelIds,
          attachmentIds: attachments.attachmentIds,
          attachmentSpoilers: attachments.attachmentSpoilers,
          captions: attachments.captions,
          temporary: temporary ?? undefined,
          scheduledFor: scheduleFor,
          timezone: scheduleTz || undefined,
          idempotencyKey: `sched-${channelId}-${crypto.randomUUID()}`,
        })
        .then(() => {
          setValue("");
          attachments.clearPending();
          setScheduleFor(null);
          setTemporary(null);
          if (activeReply) setReplyTarget(null);
          clearQuoteTargets(channelId);
          stopTyping();
          void api.putChannelDraft(channelId, { draftKey, content: "" });
        })
        .catch(() => undefined);
      return;
    }

    if (threadRootMessageId) {
      if (
        isBlankMessageContent(trimmed) &&
        attachments.readyAttachments.length === 0 &&
        deferredFiles.length === 0
      )
        return;
      sendThreadReply(channelId, threadRootMessageId, {
        content: isBlankMessageContent(trimmed) ? "" : trimmed.slice(0, LIMITS.MESSAGE_MAX_LENGTH),
        mentionedUserIds: payload.mentionedUserIds,
        mentionedChannelIds: payload.mentionedChannelIds,
        attachmentIds: attachments.attachmentIds,
        localAttachmentIds: deferredFiles.map((file) => file.id),
        attachmentSpoilers: attachments.attachmentSpoilers,
        captions: attachments.captions,
        temporary: temporary ?? undefined,
      });
    } else {
      sendMessage(channelId, {
        content: isBlankMessageContent(trimmed) ? "" : trimmed.slice(0, LIMITS.MESSAGE_MAX_LENGTH),
        mentionedUserIds: payload.mentionedUserIds,
        mentionedChannelIds: payload.mentionedChannelIds,
        replyToMessageId: activeReply?.messageId ?? null,
        quotedMessageIds: quoteIds,
        attachmentIds: attachments.attachmentIds,
        localAttachmentIds: deferredFiles.map((file) => file.id),
        attachmentSpoilers: attachments.attachmentSpoilers,
        captions: attachments.captions,
        temporary: temporary ?? undefined,
      });
      if (activeReply) setReplyTarget(null);
      clearQuoteTargets(channelId);
    }
    setValue("");
    skipNextDraftSave.current = true;
    attachments.clearPending();
    setDeferredFiles([]);
    setTemporary(null);
    setVoiceOpen(false);
    stopTyping();
    if (!outbox.hasPending("channel", channelId)) {
      void api.putChannelDraft(channelId, { draftKey, content: "" });
    }
  };

  const onGifSelect = (gif: GifItemDTO) => {
    if (composerBlocked) return;
    void sendGifMessage(channelId, gif, threadRootMessageId ?? null);
  };

  const sendDisabled =
    composerBlocked ||
    (isBlankMessageContent(value) &&
      attachments.readyAttachments.length === 0 &&
      deferredFiles.length === 0) ||
    value.length > LIMITS.MESSAGE_MAX_LENGTH ||
    attachments.hasUploading ||
    attachments.hasFailed;
  const scheduleLabel = t("composer.scheduleSend", { defaultValue: "Schedule" });
  const openMore = (view: MoreView) => {
    setMoreView(view);
    setMoreOpen(true);
  };

  return (
    <div
      className={cn("relative", compact ? "" : "px-4 pb-4 pt-1")}
      onDragEnter={(event) => {
        if (
          composerBlocked ||
          !isFileDrag(event) ||
          capabilities?.dragDropUploadsEnabled === false
        ) {
          return;
        }
        event.preventDefault();
        dragDepth.current += 1;
        setDragOver(true);
      }}
      onDragOver={(event) => {
        if (composerBlocked || !isFileDrag(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragOver(false);
      }}
      onDrop={(event) => {
        if (!isFileDrag(event)) return;
        event.preventDefault();
        event.stopPropagation();
        dragDepth.current = 0;
        setDragOver(false);
        if (composerBlocked || capabilities?.dragDropUploadsEnabled === false) return;
        const files = filesFromDataTransfer(event.dataTransfer);
        const hasFolder = Array.from(event.dataTransfer.items ?? []).some(
          (item) =>
            "webkitGetAsEntry" in item &&
            (
              item as DataTransferItem & {
                webkitGetAsEntry?: () => { isDirectory?: boolean } | null;
              }
            ).webkitGetAsEntry?.()?.isDirectory,
        );
        if (hasFolder) {
          return;
        }
        if (files.length) void handleFiles(files);
      }}
      onPaste={(event) => {
        if (capabilities?.clipboardImagesEnabled === false) return;
        const pasted = filesFromClipboard(event.nativeEvent);
        if (!shouldHandlePasteAsFiles(pasted)) return;
        event.preventDefault();
        if (pasted.text) {
          setValue((prev) => (prev ? `${prev}\n${pasted.text}` : pasted.text!));
        }
        void handleFiles(pasted.files);
      }}
    >
      {showWaitingHint && (
        <p className="mb-2 flex animate-fade-in items-center gap-1.5 px-1 text-xs text-content-faint">
          <Icon name="wifiOff" size={13} />
          {connectionPhase === "offline"
            ? t("connection.offlineComposer")
            : t("connection.waitingComposer")}
        </p>
      )}

      {capabilities?.scheduledMessagesEnabled && !threadRootMessageId && (
        <ScheduledMessagesBar channelId={channelId} />
      )}

      <div className={cn(composerShellClass, dragOver && "border-brand/60")}>
        <DropOverlay
          active={dragOver}
          targetLabel={
            threadRootMessageId
              ? t("composer.dropThread", { defaultValue: `Thread in #${channelName}` })
              : t("composer.dropChannel", { defaultValue: `#${channelName}` })
          }
        />
        {activeReply && (
          <ComposerBanner
            icon="reply"
            title={
              <Trans
                i18nKey="composer.replyingTo"
                values={{ author: activeReply.authorName }}
                components={{ b: <span className="font-semibold text-content" /> }}
              />
            }
            onClose={() => setReplyTarget(null)}
            closeLabel={t("composer.cancelReply")}
          >
            <p className="truncate text-[13px] text-content-faint">
              {activeReply.deleted ? t("message.originalUnavailable") : activeReply.excerpt}
            </p>
          </ComposerBanner>
        )}
        {!threadRootMessageId && quoteIds.length > 0 && (
          <ComposerBanner
            icon="quote"
            title={t("message.quotingCount", { count: quoteIds.length })}
            onClose={() => clearQuoteTargets(channelId)}
          >
            {quoteIds.map((id) => {
              const quoted = messages.find((item) => item.id === id);
              return (
                <p key={id} className="truncate text-[13px] text-content-faint">
                  {quoted?.content || t("message.originalUnavailable")}
                </p>
              );
            })}
          </ComposerBanner>
        )}

        <ComposerAttachmentTray
          pending={attachments.pending}
          onRemove={attachments.remove}
          onRetry={attachments.retry}
          onReorder={attachments.reorder}
          onUpdate={attachments.updateItem}
          spoilersEnabled={capabilities?.spoilersEnabled !== false}
          originalEnabled={capabilities?.originalFileUploadsEnabled !== false}
        />
        {deferredFiles.length > 0 && (
          <div className="space-y-1 border-b border-border-subtle px-3.5 py-2.5">
            {deferredFiles.map((file) => (
              <div key={file.id} className="flex items-center gap-2 text-xs">
                <Icon name="paperclip" size={13} className="shrink-0 text-content-faint" />
                <span className={cn("min-w-0 flex-1 truncate", file.missing && "text-danger")}>
                  {file.name}
                  {file.missing
                    ? ` — ${t("composer.sourceMissing")}`
                    : ` — ${t("composer.queuedUpload")}`}
                </span>
                <button
                  type="button"
                  className="text-content-faint hover:text-danger"
                  onClick={() => {
                    if (accountId) {
                      void window.orrbit.offline.deleteFile(accountId, file.id);
                    }
                    setDeferredFiles((items) => items.filter((item) => item.id !== file.id));
                  }}
                >
                  {t("common.cancel")}
                </button>
              </div>
            ))}
          </div>
        )}

        {voiceOpen && capabilities?.voiceMessagesEnabled && (
          <div className="border-b border-border-subtle p-2.5">
            <VoiceRecorder
              maxDurationSeconds={capabilities.voiceMaxDurationSeconds}
              disabled={composerBlocked}
              onRecorded={(file) => {
                void attachments.uploadFiles([file], { isVoiceMessage: true });
                setVoiceOpen(false);
              }}
              onCancel={() => setVoiceOpen(false)}
            />
          </div>
        )}

        <div className="px-4 pt-3">
          <MentionComposer
            key={`${channelId}:${threadRootMessageId ?? "main"}`}
            ref={composerRef}
            value={value}
            onChange={(next) => {
              setValue(next);
              if (next) startTyping();
              else stopTyping();
            }}
            onSubmit={submit}
            placeholder={
              threadRootMessageId
                ? t("message.threadReplyPlaceholder")
                : t("composer.messagePlaceholder", { channel: channelName })
            }
            members={members}
            channels={channels}
            disabled={composerBlocked}
          />
        </div>

        <div className="flex min-w-0 items-center gap-0.5 px-2 pb-2 pt-1">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              if (files.length) void handleFiles(files);
            }}
          />
          <ComposerToolButton
            icon="paperclip"
            label={t("dm.attachFile")}
            disabled={composerBlocked}
            onClick={() => fileInputRef.current?.click()}
          />
          <EmojiPickerPopover
            open={emojiOpen}
            onClose={() => setEmojiOpen(false)}
            mode="insert"
            recentEmojis={recentEmojis}
            onSelect={(emoji) => {
              composerRef.current?.insertAtCaret(emoji);
              setEmojiOpen(false);
            }}
          >
            <ComposerToolButton
              icon="smile"
              label={t("emoji.search")}
              active={emojiOpen}
              disabled={composerBlocked}
              onClick={() => setEmojiOpen((open) => !open)}
            />
          </EmojiPickerPopover>
          {gifsEnabled && (
            <ComposerToolButton
              label={t("gif.search", { defaultValue: "GIF" })}
              active={gifOpen}
              disabled={composerBlocked}
              onClick={() => setGifOpen(true)}
            >
              <span className="rounded-[5px] border-[1.5px] border-current px-[3px] text-[9px] font-extrabold leading-[13px]">
                GIF
              </span>
            </ComposerToolButton>
          )}
          {capabilities?.voiceMessagesEnabled && (
            <ComposerToolButton
              icon="mic"
              label={t("composer.recordVoice", { defaultValue: "Voice message" })}
              active={voiceOpen}
              disabled={composerBlocked}
              onClick={() => setVoiceOpen((open) => !open)}
            />
          )}
          <ComposerMoreMenu
            open={moreOpen}
            onOpenChange={(open) => {
              setMoreOpen(open);
              if (!open) setMoreView("root");
            }}
            view={moreView}
            disabled={composerBlocked}
            activeCount={(scheduleFor ? 1 : 0) + (temporary ? 1 : 0)}
          >
            {moreView === "schedule" && capabilities?.scheduledMessagesEnabled ? (
              <>
                <ComposerMenuHeader
                  title={t("composer.schedule", { defaultValue: "Schedule" })}
                  onBack={() => setMoreView("root")}
                />
                <ScheduleMessagePanel
                  value={scheduleFor}
                  maxDaysAhead={capabilities.scheduledMaxDaysAhead}
                  onChange={(iso, tz, close) => {
                    setScheduleFor(iso);
                    setScheduleTz(tz);
                    if (close) setMoreOpen(false);
                  }}
                  onClear={() => {
                    setScheduleFor(null);
                    setMoreOpen(false);
                  }}
                />
              </>
            ) : moreView === "temporary" && capabilities?.temporaryMessagesEnabled ? (
              <>
                <ComposerMenuHeader
                  title={t("composer.temporary", { defaultValue: "Temporary" })}
                  onBack={() => setMoreView("root")}
                />
                <TemporaryMessagePanel
                  value={temporary}
                  allowedKinds={capabilities.temporaryAllowedKinds ?? []}
                  onChange={(next) => {
                    setTemporary(next);
                    setMoreOpen(false);
                  }}
                />
              </>
            ) : (
              <>
                <div onMouseDown={(event) => event.preventDefault()}>
                  <ComposerMoreItem
                    icon={<Icon name="eyeOff" size={15} />}
                    label={t("message.spoiler", { defaultValue: "Spoiler" })}
                    hint={t("composer.spoilerHint")}
                    onClick={() => {
                      composerRef.current?.wrapSelectionAsSpoiler();
                      setMoreOpen(false);
                    }}
                  />
                </div>
                {capabilities?.scheduledMessagesEnabled && (
                  <ComposerMoreItem
                    icon={<Icon name="clock" size={15} />}
                    label={t("composer.scheduleMessage")}
                    hint={
                      scheduleFor ? formatScheduledAt(scheduleFor) : t("composer.scheduleHintShort")
                    }
                    active={Boolean(scheduleFor)}
                    submenu
                    onClick={() => setMoreView("schedule")}
                  />
                )}
                {capabilities?.temporaryMessagesEnabled &&
                  (capabilities.temporaryAllowedKinds?.length ?? 0) > 0 && (
                    <ComposerMoreItem
                      icon={<Icon name="timer" size={15} />}
                      label={t("composer.temporaryMessage")}
                      hint={
                        temporary ? temporaryLabel(temporary, t) : t("composer.temporaryHintShort")
                      }
                      active={Boolean(temporary)}
                      submenu
                      onClick={() => setMoreView("temporary")}
                    />
                  )}
              </>
            )}
          </ComposerMoreMenu>

          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden pl-1.5">
            {scheduleFor && (
              <ComposerChip
                icon="clock"
                label={formatScheduledAt(scheduleFor)}
                onClick={() => openMore("schedule")}
                onRemove={() => setScheduleFor(null)}
                removeLabel={t("composer.clearSchedule", { defaultValue: "Send now instead" })}
              />
            )}
            {temporary && (
              <ComposerChip
                icon="timer"
                label={temporaryLabel(temporary, t)}
                onClick={() => openMore("temporary")}
                onRemove={() => setTemporary(null)}
                removeLabel={t("composer.temporaryOff", { defaultValue: "Not temporary" })}
              />
            )}
          </div>

          <ComposerCharCount length={value.length} max={LIMITS.MESSAGE_MAX_LENGTH} />
          <ComposerSendButton
            disabled={sendDisabled}
            scheduled={Boolean(scheduleFor)}
            label={scheduleFor ? scheduleLabel : t("composer.send")}
            onClick={() => composerRef.current?.submit()}
          />
        </div>
      </div>
      {activeWorkspaceId && gifOpen ? (
        <GifPicker
          open={gifOpen}
          workspaceId={activeWorkspaceId}
          settings={gifSettings}
          onClose={() => setGifOpen(false)}
          onSelect={onGifSelect}
        />
      ) : null}
    </div>
  );
}
