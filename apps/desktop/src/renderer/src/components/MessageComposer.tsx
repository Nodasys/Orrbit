import type {
  ComposerCapabilitiesDTO,
  GifItemDTO,
  MessageDTO,
  TemporaryPolicyInput,
  WorkspaceGifSettingsDTO,
} from "@orrbit/shared";
import { isBlankMessageContent, LIMITS } from "@orrbit/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { OfflineAttachmentPlaceholder } from "../../../preload/bridge-types.js";
import { useComposerAttachments } from "../hooks/useComposerAttachments.js";
import { api } from "../lib/api.js";
import { filesFromClipboard, shouldHandlePasteAsFiles } from "../lib/clipboard-files.js";
import { cn } from "../lib/cn.js";
import { canSendMessages } from "../lib/connection-send-policy.js";
import { composerSendButtonClass, composerShellClass } from "../lib/fieldStyles.js";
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
import { ComposerMoreItem, ComposerMoreMenu } from "./composer/ComposerMoreMenu.js";
import { DropOverlay } from "./composer/DropOverlay.js";
import { ScheduledMessagesBar } from "./composer/ScheduledMessagesBar.js";
import { ScheduleMessagePopover } from "./composer/ScheduleMessagePopover.js";
import { TemporaryMessagePicker } from "./composer/TemporaryMessagePicker.js";
import { VoiceRecorder } from "./composer/VoiceRecorder.js";
import { EmojiPickerPopover } from "./messages/EmojiPicker.js";
import { GifPicker } from "./messages/GifMessage.js";
import { MentionComposer, type MentionComposerHandle } from "./messages/MentionComposer.js";
import { Icon } from "./ui/Icons.js";

const EMPTY_QUOTE_IDS: string[] = [];
const EMPTY_MESSAGES: MessageDTO[] = [];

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
                    excerpt: reply.content.replace(/\s+/g, " ").trim().slice(0, 120),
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
      return;
    }
    if (draftTimer.current) clearTimeout(draftTimer.current);
    const save = () => {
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
    draftTimer.current = setTimeout(save, 600);
    return () => {
      if (draftTimer.current) {
        clearTimeout(draftTimer.current);
        save();
      }
    };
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

  return (
    <div
      className={cn("relative", compact ? "" : "px-4 pb-4 pt-2")}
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
      <DropOverlay
        active={dragOver}
        targetLabel={
          threadRootMessageId
            ? t("composer.dropThread", { defaultValue: `Thread in #${channelName}` })
            : t("composer.dropChannel", { defaultValue: `#${channelName}` })
        }
      />
      {activeReply && (
        <div className="mb-2 flex items-start justify-between gap-2 rounded-md border border-border bg-bg-panel px-3 py-2">
          <div className="min-w-0">
            <p className="text-[11px] text-content-faint">
              {t("message.replyingTo", { author: activeReply.authorName })}
            </p>
            <p className="truncate text-sm text-content-muted">
              {activeReply.deleted ? t("message.originalUnavailable") : activeReply.excerpt}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReplyTarget(null)}
            className="shrink-0 rounded-md p-1 text-content-faint hover:bg-bg-hover hover:text-content"
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
      {!threadRootMessageId && quoteIds.length > 0 && (
        <div className="mb-2 flex items-start justify-between gap-2 rounded-md border border-border bg-bg-panel px-3 py-2">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-[11px] text-content-faint">
              {t("message.quotingCount", { count: quoteIds.length })}
            </p>
            {quoteIds.map((id) => {
              const quoted = messages.find((item) => item.id === id);
              return (
                <p key={id} className="truncate text-sm text-content-muted">
                  {quoted?.content || t("message.originalUnavailable")}
                </p>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => clearQuoteTargets(channelId)}
            className="shrink-0 rounded-md p-1 text-content-faint hover:bg-bg-hover hover:text-content"
          >
            <Icon name="close" size={14} />
          </button>
        </div>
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
        <div className="mb-2 space-y-1 rounded-md border border-border bg-bg-panel p-2">
          {deferredFiles.map((file) => (
            <div key={file.id} className="flex items-center justify-between gap-2 text-xs">
              <span className={cn("truncate", file.missing && "text-danger")}>
                {file.name}
                {file.missing ? " — source file missing" : " — queued for upload"}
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
        <div className="mb-2">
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

      {showWaitingHint && (
        <p className="mb-2 text-xs text-content-faint">
          {connectionPhase === "offline"
            ? t("connection.offlineComposer")
            : t("connection.waitingComposer")}
        </p>
      )}

      {capabilities?.scheduledMessagesEnabled && !threadRootMessageId && (
        <ScheduledMessagesBar channelId={channelId} />
      )}

      <div className={cn(composerShellClass, dragOver && "ring-2 ring-brand/40")}>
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
        <button
          type="button"
          disabled={composerBlocked}
          onClick={() => fileInputRef.current?.click()}
          className="app-no-drag shrink-0 rounded-md p-2 text-content-faint hover:bg-bg-hover hover:text-content disabled:opacity-40"
          aria-label={t("dm.attachFile")}
        >
          <Icon name="plus" size={16} />
        </button>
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
          <button
            type="button"
            disabled={composerBlocked}
            onClick={() => setEmojiOpen((open) => !open)}
            className="app-no-drag shrink-0 rounded-md p-2 text-content-faint hover:bg-bg-hover hover:text-content disabled:opacity-40"
            aria-label={t("emoji.search")}
            title={t("emoji.search")}
          >
            <Icon name="smile" size={16} />
          </button>
        </EmojiPickerPopover>
        <ComposerMoreMenu
          disabled={composerBlocked}
          activeCount={(scheduleFor ? 1 : 0) + (temporary ? 1 : 0) + (voiceOpen ? 1 : 0)}
        >
          {capabilities?.voiceMessagesEnabled && (
            <ComposerMoreItem
              icon={<Icon name="volume" size={14} />}
              label={t("composer.recordVoice", { defaultValue: "Voice message" })}
              active={voiceOpen}
              onClick={() => setVoiceOpen((v) => !v)}
            />
          )}
          <ComposerMoreItem
            icon={<span className="text-[10px] font-bold">GIF</span>}
            label={t("gif.search", { defaultValue: "GIF" })}
            disabled={!gifsEnabled}
            onClick={() => setGifOpen(true)}
          />
          <div onMouseDown={(event) => event.preventDefault()}>
            <ComposerMoreItem
              icon={<Icon name="eyeOff" size={14} />}
              label={t("message.spoiler", { defaultValue: "Spoiler" })}
              onClick={() => composerRef.current?.wrapSelectionAsSpoiler()}
            />
          </div>
          {capabilities?.scheduledMessagesEnabled && (
            <div className="border-t border-border px-1 pt-1">
              <p className="px-1 pb-1 text-[10px] font-medium uppercase tracking-wide text-content-faint">
                {t("composer.schedule", { defaultValue: "Schedule" })}
              </p>
              <ScheduleMessagePopover
                value={scheduleFor}
                maxDaysAhead={capabilities.scheduledMaxDaysAhead}
                onChange={(iso, tz) => {
                  setScheduleFor(iso);
                  setScheduleTz(tz);
                }}
                onClear={() => setScheduleFor(null)}
              />
            </div>
          )}
          {capabilities?.temporaryMessagesEnabled && (
            <div className="border-t border-border px-1 pt-1">
              <p className="px-1 pb-1 text-[10px] font-medium uppercase tracking-wide text-content-faint">
                {t("composer.temporary", { defaultValue: "Temporary" })}
              </p>
              <TemporaryMessagePicker
                value={temporary}
                allowedKinds={capabilities?.temporaryAllowedKinds ?? []}
                enabled
                onChange={setTemporary}
              />
            </div>
          )}
        </ComposerMoreMenu>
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
        <button
          type="button"
          onClick={() => composerRef.current?.submit()}
          disabled={
            composerBlocked ||
            (isBlankMessageContent(value) &&
              attachments.readyAttachments.length === 0 &&
              deferredFiles.length === 0) ||
            attachments.hasUploading ||
            attachments.hasFailed
          }
          className={composerSendButtonClass}
          aria-label={
            scheduleFor
              ? t("composer.scheduleSend", { defaultValue: "Schedule" })
              : t("composer.send")
          }
        >
          {scheduleFor
            ? t("composer.scheduleSend", { defaultValue: "Schedule" })
            : t("composer.send")}
        </button>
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
