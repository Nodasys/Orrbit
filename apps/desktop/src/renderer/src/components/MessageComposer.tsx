import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { GifItemDTO, MediaAttachmentDTO, WorkspaceGifSettingsDTO } from "@orrbit/shared";
import { LIMITS, MEDIA_LIMITS } from "@orrbit/shared";
import { api } from "../lib/api.js";
import { useChatStore } from "../store/chat.js";
import { canSendMessages } from "../lib/connection-send-policy.js";
import { useConnectionStore } from "../store/connection.js";
import { useMessageUiStore } from "../store/messageUi.js";
import { useThreadStore } from "../store/thread.js";
import { socketManager } from "../lib/socket.js";
import { composerShellClass, composerSendButtonClass } from "../lib/fieldStyles.js";
import { MentionComposer, type MentionComposerHandle } from "./messages/MentionComposer.js";
import { GifPicker } from "./messages/GifMessage.js";
import { EmojiPickerPopover } from "./messages/EmojiPicker.js";
import { cn } from "../lib/cn.js";
import { Icon } from "./ui/Icons.js";
import { filesFromDataTransfer, isFileDrag } from "../lib/file-drag.js";

interface PendingFile {
  localId: string;
  file: File;
  progress: number;
  status: "uploading" | "ready" | "failed";
  error?: string;
  attachment?: MediaAttachmentDTO;
  sessionId?: string;
  previewUrl?: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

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
  const replyTarget = useMessageUiStore((s) => s.replyTarget);
  const setReplyTarget = useMessageUiStore((s) => s.setReplyTarget);
  const activeWorkspaceId = useChatStore((s) => s.activeWorkspaceId);
  const members = useChatStore((s) => s.workspaceMembers);
  const channels = useChatStore((s) => s.channels);
  const connectionPhase = useConnectionStore((s) => s.phase);
  const apiReachable = useConnectionStore((s) => s.apiReachable);
  const canSend = canSendMessages(connectionPhase, apiReachable);
  const composerBlocked = !canSend || disabled;
  const showWaitingHint = !canSend && connectionPhase !== "initializing";
  const [value, setValue] = useState("");
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [gifOpen, setGifOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [recentEmojis, setRecentEmojis] = useState<string[]>([]);
  const [gifSettings, setGifSettings] = useState<WorkspaceGifSettingsDTO | null>(null);
  const typingRef = useRef(false);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composerRef = useRef<MentionComposerHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingCountRef = useRef(0);
  const dragDepth = useRef(0);
  const [dragOver, setDragOver] = useState(false);
  const gifsEnabled = gifSettings?.gifsEnabled !== false && gifSettings?.provider !== "disabled";
  const activeReply = !threadRootMessageId && replyTarget?.channelId === channelId ? replyTarget : null;

  useEffect(() => {
    pendingCountRef.current = pending.length;
  }, [pending.length]);

  useEffect(() => {
    setValue("");
    setPending((list) => {
      for (const item of list) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
      return [];
    });
    pendingCountRef.current = 0;
    stopTyping();
  }, [channelId, threadRootMessageId]);

  useEffect(() => {
    if (!activeWorkspaceId) {
      setGifSettings(null);
      return;
    }
    void api.getWorkspaceGifSettings(activeWorkspaceId).then((result) => setGifSettings(result.settings));
    void api.getUserEmojiUsage().then((result) => setRecentEmojis(result.usage.map((item) => item.emoji)));
  }, [activeWorkspaceId]);

  const uploadFiles = async (files: File[]) => {
    if (composerBlocked || files.length === 0) return;
    const remaining = MEDIA_LIMITS.MAX_FILES_PER_MESSAGE - pendingCountRef.current;
    if (remaining <= 0) return;
    const slice = files.slice(0, remaining);
    pendingCountRef.current += slice.length;

    for (const file of slice) {
      const localId = crypto.randomUUID();
      const previewUrl = file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined;
      setPending((list) => [
        ...list,
        { localId, file, progress: 0, status: "uploading", previewUrl },
      ]);
      try {
        const session = await api.createMediaUploadSession({
          channelId,
          filename: file.name,
          mimeType: file.type || undefined,
          sizeBytes: file.size,
          sendAsDocument: false,
          idempotencyKey: `ch-${channelId}-${localId}`,
          chunked: false,
        });
        const completed = await api.uploadMediaFile(session.id, file, (ratio) => {
          setPending((list) =>
            list.map((item) =>
              item.localId === localId ? { ...item, progress: ratio, sessionId: session.id } : item,
            ),
          );
        });
        if (!completed.attachment) throw new Error("Upload produced no attachment");
        setPending((list) =>
          list.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  progress: 1,
                  status: "ready",
                  attachment: completed.attachment!,
                  sessionId: session.id,
                }
              : item,
          ),
        );
      } catch (err) {
        setPending((list) =>
          list.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  status: "failed",
                  error: err instanceof Error ? err.message : "Upload failed",
                }
              : item,
          ),
        );
      }
    }
  };

  useEffect(() => {
    if (!incomingFiles?.length) return;
    const batch = incomingFiles;
    onIncomingFilesConsumed?.();
    void uploadFiles(batch);
  }, [incomingFiles]);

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

  const submit = (payload: {
    content: string;
    mentionedUserIds: string[];
    mentionedChannelIds: string[];
  }) => {
    const trimmed = payload.content.trim();
    const readyAttachments = pending.filter((item) => item.status === "ready" && item.attachment);
    if ((!trimmed && readyAttachments.length === 0) || composerBlocked) return;
    if (pending.some((item) => item.status === "uploading")) return;

    if (threadRootMessageId) {
      if (!trimmed) return;
      sendThreadReply(channelId, threadRootMessageId, {
        content: trimmed.slice(0, LIMITS.MESSAGE_MAX_LENGTH),
        mentionedUserIds: payload.mentionedUserIds,
        mentionedChannelIds: payload.mentionedChannelIds,
      });
    } else {
      sendMessage(channelId, {
        content: trimmed.slice(0, LIMITS.MESSAGE_MAX_LENGTH),
        mentionedUserIds: payload.mentionedUserIds,
        mentionedChannelIds: payload.mentionedChannelIds,
        replyToMessageId: activeReply?.messageId ?? null,
        attachmentIds: readyAttachments.map((item) => item.attachment!.id),
      });
      if (activeReply) setReplyTarget(null);
    }
    setValue("");
    setPending((list) => {
      for (const item of list) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
      return [];
    });
    pendingCountRef.current = 0;
    stopTyping();
  };

  const onGifSelect = (gif: GifItemDTO) => {
    if (composerBlocked) return;
    void sendGifMessage(channelId, gif, threadRootMessageId ?? null);
  };

  return (
    <div
      className={cn("relative", compact ? "" : "px-4 pb-4 pt-2")}
      onDragEnter={(event) => {
        if (composerBlocked || !isFileDrag(event)) return;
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
        if (composerBlocked) return;
        const files = filesFromDataTransfer(event.dataTransfer);
        if (files.length) void uploadFiles(files);
      }}
    >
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
      {pending.length > 0 && (
        <div className="mb-2 space-y-1">
          {pending.map((item) => (
            <div
              key={item.localId}
              className="flex items-center gap-2 rounded-md border border-border bg-bg-panel px-2 py-1.5"
            >
              {item.previewUrl ? (
                <img
                  src={item.previewUrl}
                  alt=""
                  className="h-10 w-10 shrink-0 rounded object-cover"
                />
              ) : null}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] text-content">{item.file.name}</p>
                <p className="text-[10px] text-content-faint">
                  {formatBytes(item.file.size)}
                  {item.status === "uploading"
                    ? ` · ${Math.round(item.progress * 100)}%`
                    : item.status === "failed"
                      ? ` · ${item.error ?? "failed"}`
                      : ""}
                </p>
                {item.status === "uploading" && (
                  <div className="mt-1 h-1 overflow-hidden rounded bg-bg-raised">
                    <div
                      className="h-full bg-brand transition-all"
                      style={{ width: `${Math.round(item.progress * 100)}%` }}
                    />
                  </div>
                )}
              </div>
              <button
                type="button"
                className="rounded p-1 text-content-faint hover:bg-bg-hover"
                onClick={() => {
                  if (item.sessionId && item.status === "uploading") {
                    void api.cancelMediaUpload(item.sessionId).catch(() => undefined);
                  }
                  if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
                  setPending((list) => list.filter((entry) => entry.localId !== item.localId));
                  pendingCountRef.current = Math.max(0, pendingCountRef.current - 1);
                }}
              >
                <Icon name="close" size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
      {showWaitingHint && (
        <p className="mb-2 text-xs text-content-faint">
          {connectionPhase === "offline"
            ? t("connection.offlineComposer")
            : t("connection.waitingComposer")}
        </p>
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
            if (files.length) void uploadFiles(files);
          }}
        />
        <button
          type="button"
          disabled={composerBlocked}
          onClick={() => fileInputRef.current?.click()}
          className="app-no-drag rounded-md p-2 text-content-faint hover:bg-bg-hover hover:text-content disabled:opacity-40"
          aria-label={t("dm.attachFile")}
        >
          <Icon name="plus" size={16} />
        </button>
        <div className="relative shrink-0">
          <button
            type="button"
            disabled={composerBlocked}
            onClick={() => setEmojiOpen((open) => !open)}
            className="app-no-drag rounded-md px-2 py-1 text-xs text-content-muted hover:bg-bg-hover hover:text-content disabled:opacity-40"
          >
            🙂
          </button>
          <EmojiPickerPopover
            open={emojiOpen}
            mode="insert"
            recentEmojis={recentEmojis}
            onSelect={(emoji) => {
              composerRef.current?.insertAtCaret(emoji);
              setEmojiOpen(false);
            }}
            onClose={() => setEmojiOpen(false)}
          />
        </div>
        <button
          type="button"
          disabled={composerBlocked || !gifsEnabled}
          onClick={() => setGifOpen(true)}
          className={cn(
            "app-no-drag shrink-0 rounded-md px-2 py-1 text-xs text-content-muted hover:bg-bg-hover hover:text-content disabled:opacity-40",
          )}
          title={gifsEnabled ? t("gif.search") : t("gif.unavailable")}
        >
          GIF
        </button>
        <MentionComposer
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
            (!value.trim() && !pending.some((item) => item.status === "ready")) ||
            pending.some((item) => item.status === "uploading")
          }
          className={composerSendButtonClass}
        >
          {t("composer.send")}
        </button>
      </div>
      {activeWorkspaceId && (
        <GifPicker
          open={gifOpen}
          workspaceId={activeWorkspaceId}
          settings={gifSettings}
          onClose={() => setGifOpen(false)}
          onSelect={onGifSelect}
        />
      )}
    </div>
  );
}
