import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  DM_LIMITS,
  MEDIA_LIMITS,
  applySpoilerRanges,
  isBlankMessageContent,
  type DmMessageDTO,
  type MediaAttachmentDTO,
} from "@orrbit/shared";
import { useDmStore } from "../../store/dm.js";
import { useAuthStore } from "../../store/auth.js";
import { offlineAccountId } from "../../lib/offline-account.js";
import { canSendMessages } from "../../lib/connection-send-policy.js";
import { useConnectionStore } from "../../store/connection.js";
import { composerSendButtonClass, composerShellClass } from "../../lib/fieldStyles.js";
import { cn } from "../../lib/cn.js";
import { Icon } from "../ui/Icons.js";
import { api } from "../../lib/api.js";
import { filesFromDataTransfer, isFileDrag } from "../../lib/file-drag.js";
import type { OfflineAttachmentPlaceholder } from "../../../../preload/bridge-types.js";

const EMPTY_QUOTE_IDS: string[] = [];
const EMPTY_MESSAGES: DmMessageDTO[] = [];

interface PendingFile {
  localId: string;
  file: File;
  progress: number;
  status: "queued" | "uploading" | "ready" | "failed";
  error?: string;
  attachment?: MediaAttachmentDTO;
  sessionId?: string;
  sendAsDocument: boolean;
  spoiler: boolean;
  previewUrl?: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DmComposer({
  conversationId,
  incomingFiles,
  onIncomingFilesConsumed,
  threadRootId,
}: {
  conversationId: string;
  incomingFiles?: File[] | null;
  onIncomingFilesConsumed?: () => void;
  threadRootId?: string | null;
}) {
  const { t } = useTranslation();
  const sendMessage = useDmStore((s) => s.sendMessage);
  const setDraft = useDmStore((s) => s.setDraft);
  const typingStart = useDmStore((s) => s.typingStart);
  const typingStop = useDmStore((s) => s.typingStop);
  const draft = useDmStore((s) => s.draftsByConversation[conversationId]);
  const replyTarget = useDmStore((s) => s.replyTargetByConversation[conversationId] ?? null);
  const setReplyTarget = useDmStore((s) => s.setReplyTarget);
  const quoteIds = useDmStore(
    (s) => s.quoteIdsByConversation[conversationId] ?? EMPTY_QUOTE_IDS,
  );
  const clearQuoteTargets = useDmStore((s) => s.clearQuoteTargets);
  const messages = useDmStore(
    (s) => s.messagesByConversation[conversationId] ?? EMPTY_MESSAGES,
  );
  const canSendDetail = useDmStore((s) => s.activeDetail?.canSend !== false);
  const sendBlockedReason = useDmStore((s) => s.activeDetail?.sendBlockedReason);
  const connectionPhase = useConnectionStore((s) => s.phase);
  const apiReachable = useConnectionStore((s) => s.apiReachable);
  const canUpload = canSendMessages(connectionPhase, apiReachable) && canSendDetail;
  const canQueue = canSendDetail;
  const [value, setValue] = useState(draft?.content ?? "");
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [deferredFiles, setDeferredFiles] = useState<OfflineAttachmentPlaceholder[]>([]);
  const [spoilerRanges, setSpoilerRanges] = useState<
    Array<{ id: string; start: number; end: number; text: string }>
  >([]);
  const [dragOver, setDragOver] = useState(false);
  const dragDepth = useRef(0);
  const typingRef = useRef(false);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const spoilerSelectionRef = useRef({ start: 0, end: 0 });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingCountRef = useRef(0);

  useEffect(() => {
    pendingCountRef.current = pending.length;
  }, [pending.length]);

  useEffect(() => {
    setValue(draft?.content ?? "");
    setSpoilerRanges([]);
    setPending((list) => {
      for (const item of list) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
      return [];
    });
    dragDepth.current = 0;
    setDragOver(false);
    const userId = useAuthStore.getState().user?.id;
    const accountId = userId ? offlineAccountId(userId) : null;
    if (accountId) {
      void window.orrbit.offline.load(accountId).then((state) => {
        const local = state.drafts.find((item) => item.key === `dm:${conversationId}`);
        const ids = new Set(
          local?.attachmentPlaceholders?.map((item) => item.id) ?? [],
        );
        setDeferredFiles(state.attachments.filter((item) => ids.has(item.id)));
      });
    }
  }, [conversationId]);

  useEffect(() => {
    setValue(draft?.content ?? "");
  }, [draft?.content]);

  useEffect(() => {
    return () => stopTyping();
  }, [conversationId]);

  const uploadFiles = async (files: File[], sendAsDocument = false) => {
    if (files.length === 0) return;
    if (!canUpload) {
      const userId = useAuthStore.getState().user?.id;
      const accountId = userId ? offlineAccountId(userId) : null;
      if (!accountId) return;
      const stagedFiles: OfflineAttachmentPlaceholder[] = [];
      for (const file of files.slice(0, Math.max(0, 10 - deferredFiles.length))) {
        const staged = await window.orrbit.offline.stageFile(accountId, file);
        stagedFiles.push(staged);
      }
      const next = [...deferredFiles, ...stagedFiles];
      setDeferredFiles(next);
      setDraft(conversationId, value, replyTarget?.id ?? null, next, quoteIds);
      return;
    }
    const remaining = MEDIA_LIMITS.MAX_FILES_PER_MESSAGE - pendingCountRef.current;
    if (remaining <= 0) return;
    const slice = files.slice(0, remaining);
    pendingCountRef.current += slice.length;

    for (const file of slice) {
      const localId = crypto.randomUUID();
      const previewUrl = file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined;
      setPending((list) => [
        ...list,
        {
          localId,
          file,
          progress: 0,
          status: "uploading",
          sendAsDocument,
          spoiler: false,
          previewUrl,
        },
      ]);
      try {
        const isVoiceMessage =
          file.name.toLowerCase().startsWith("voice-") ||
          file.type.startsWith("audio/webm");
        const session = await api.createMediaUploadSession({
          dmConversationId: conversationId,
          filename: isVoiceMessage && !file.name.startsWith("voice-")
            ? `voice-${file.name}`
            : file.name,
          mimeType: file.type || undefined,
          sizeBytes: file.size,
          sendAsDocument,
          spoiler: false,
          isVoiceMessage,
          idempotencyKey: `dm-${conversationId}-${localId}`,
          chunked: file.size > MEDIA_LIMITS.MAX_CHUNK_SIZE_BYTES,
        });
        const completed = await api.uploadMediaFile(session.id, file, (ratio) => {
          setPending((list) =>
            list.map((item) =>
              item.localId === localId ? { ...item, progress: ratio, sessionId: session.id } : item,
            ),
          );
        }, undefined, session);
        if (!completed.attachment) throw new Error("Upload produced no attachment");
        if (!["ready", "queued", "processing"].includes(completed.attachment.status)) {
          throw new Error(completed.attachment.processingError ?? "File is unavailable");
        }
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
      typingStart(conversationId);
    }
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = setTimeout(stopTyping, 2500);
  };

  const stopTyping = () => {
    if (typingRef.current) {
      typingRef.current = false;
      typingStop(conversationId);
    }
    if (stopTimer.current) {
      clearTimeout(stopTimer.current);
      stopTimer.current = null;
    }
  };

  const submit = () => {
    const content = applySpoilerRanges(value, spoilerRanges).trim();
    const readyAttachments = pending.filter((item) => item.status === "ready" && item.attachment);
    if (
      (isBlankMessageContent(content) &&
        readyAttachments.length === 0 &&
        deferredFiles.length === 0) ||
      !canQueue
    ) return;
    if (pending.some((item) => item.status === "uploading")) return;

    sendMessage(conversationId, {
      content: isBlankMessageContent(content)
        ? ""
        : content.slice(0, DM_LIMITS.MESSAGE_MAX_LENGTH),
      replyToMessageId: replyTarget?.id ?? draft?.replyToMessageId ?? null,
      parentId: threadRootId ?? null,
      quotedMessageIds: quoteIds,
      attachmentIds: readyAttachments.map((item) => item.attachment!.id),
      localAttachmentIds: deferredFiles.map((item) => item.id),
      attachmentSpoilers: readyAttachments.map((item) => item.spoiler),
    });
    setValue("");
    setSpoilerRanges([]);
    clearQuoteTargets(conversationId);
    setReplyTarget(conversationId, null);
    setPending((list) => {
      for (const item of list) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
      return [];
    });
    pendingCountRef.current = 0;
    setDeferredFiles([]);
    stopTyping();
    textareaRef.current?.focus();
  };

  const wrapSelectionAsSpoiler = () => {
    const el = textareaRef.current;
    if (!el) return;
    let start = el.selectionStart;
    let end = el.selectionEnd;
    if (start === end && spoilerSelectionRef.current.start !== spoilerSelectionRef.current.end) {
      start = spoilerSelectionRef.current.start;
      end = spoilerSelectionRef.current.end;
    }
    if (start === end) {
      if (!value.trim()) return;
      start = 0;
      end = value.length;
    }
    const text = value.slice(start, end);
    if (!text.trim()) return;
    setSpoilerRanges((prev) => {
      const withoutOverlap = prev.filter((range) => range.end <= start || range.start >= end);
      return [...withoutOverlap, { id: crypto.randomUUID(), start, end, text }];
    });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(end, end);
    });
  };

  const onPaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...event.clipboardData.files];
    if (files.length > 0) {
      event.preventDefault();
      void uploadFiles(files);
    }
  };

  const onDragEnter = (event: React.DragEvent) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current += 1;
    setDragOver(true);
  };

  const onDragOver = (event: React.DragEvent) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
  };

  const onDragLeave = (event: React.DragEvent) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragOver(false);
  };

  const onDrop = (event: React.DragEvent) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current = 0;
    setDragOver(false);
    const files = filesFromDataTransfer(event.dataTransfer);
    if (files.length) void uploadFiles(files);
  };

  return (
    <div
      className="relative px-3 pb-3 pt-2"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {replyTarget && (
        <div className="mb-2 flex items-start justify-between gap-2 rounded-md border border-border bg-bg-panel px-3 py-2">
          <div className="min-w-0">
            <p className="text-[11px] text-content-faint">
              {t("dm.replyingTo", {
                author:
                  replyTarget.sender?.nickname ||
                  replyTarget.sender?.displayName ||
                  replyTarget.sender?.username ||
                  t("dm.unknownUser"),
              })}
            </p>
            <p className="truncate text-sm text-content-muted">{replyTarget.content}</p>
          </div>
          <button
            type="button"
            onClick={() => setReplyTarget(conversationId, null)}
            className="shrink-0 rounded-md p-1 text-content-faint hover:bg-bg-hover hover:text-content"
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
      {quoteIds.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-border bg-bg-panel px-3 py-2">
          <p className="text-[11px] text-content-faint">
            {t("dm.quotingCount", { count: quoteIds.length })}
          </p>
          {quoteIds.map((id) => {
            const msg = messages.find((m) => m.id === id);
            return (
              <span
                key={id}
                className="max-w-[140px] truncate rounded bg-bg-raised px-2 py-0.5 text-[11px] text-content-muted"
              >
                {msg?.content?.slice(0, 40) || id.slice(0, 8)}
              </span>
            );
          })}
          <button
            type="button"
            onClick={() => clearQuoteTargets(conversationId)}
            className="ml-auto text-[11px] text-content-faint hover:text-content"
          >
            {t("common.clear", { defaultValue: "Clear" })}
          </button>
        </div>
      )}
      {spoilerRanges.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1">
          {spoilerRanges.map((range) => (
            <span
              key={range.id}
              className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-bg-raised px-2 py-0.5 text-[11px] text-content-muted"
            >
              <Icon name="eyeOff" size={12} className="shrink-0 text-content-faint" />
              <span className="truncate">{range.text}</span>
              <button
                type="button"
                className="shrink-0 rounded p-0.5 text-content-faint hover:bg-bg-hover hover:text-content"
                onClick={() =>
                  setSpoilerRanges((prev) => prev.filter((item) => item.id !== range.id))
                }
              >
                <Icon name="close" size={10} />
              </button>
            </span>
          ))}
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
                  className={cn(
                    "h-10 w-10 shrink-0 rounded object-cover",
                    item.spoiler && "blur-sm",
                  )}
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
                className={cn(
                  "rounded p-1.5",
                  item.spoiler
                    ? "bg-brand/20 text-brand"
                    : "text-content-faint hover:bg-bg-hover hover:text-content",
                )}
                title={t("dm.spoiler")}
                aria-label={t("dm.spoiler")}
                aria-pressed={item.spoiler}
                onClick={() =>
                  setPending((list) =>
                    list.map((entry) =>
                      entry.localId === item.localId
                        ? { ...entry, spoiler: !entry.spoiler }
                        : entry,
                    ),
                  )
                }
              >
                <Icon name="eyeOff" size={14} />
              </button>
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
      {!canSendDetail && sendBlockedReason && (
        <p className="mb-2 text-[11px] text-content-faint">
          {sendBlockedReason === "e2ee_not_available"
            ? "End-to-end encryption is not currently available. Orrbit will not send this message through the server-readable pipeline."
            : sendBlockedReason}
        </p>
      )}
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
                  const userId = useAuthStore.getState().user?.id;
                  const accountId = userId ? offlineAccountId(userId) : null;
                  if (accountId) {
                    void window.orrbit.offline.deleteFile(accountId, file.id);
                  }
                  setDeferredFiles((items) => {
                    const next = items.filter((item) => item.id !== file.id);
                    setDraft(
                      conversationId,
                      value,
                      replyTarget?.id ?? null,
                      next,
                      quoteIds,
                    );
                    return next;
                  });
                }}
              >
                {t("common.cancel")}
              </button>
            </div>
          ))}
        </div>
      )}
      <div
        className={cn(
          composerShellClass,
          !canQueue && "opacity-70",
          dragOver && "ring-2 ring-brand/40",
        )}
      >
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
          disabled={!canQueue}
          onClick={() => fileInputRef.current?.click()}
          className="rounded-md p-2 text-content-faint hover:bg-bg-hover hover:text-content"
          aria-label={t("dm.attachFile")}
        >
          <Icon name="plus" size={16} />
        </button>
        <button
          type="button"
          disabled={!canQueue}
          onMouseDown={(event) => event.preventDefault()}
          onClick={wrapSelectionAsSpoiler}
          className="rounded-md p-2 text-content-faint hover:bg-bg-hover hover:text-content"
          title={t("dm.spoilerHint")}
          aria-label={t("dm.spoiler")}
        >
          <Icon name="eyeOff" size={16} />
        </button>
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          disabled={!canQueue}
          placeholder={t("dm.composerPlaceholder")}
          aria-label={t("composer.messageInput", { defaultValue: "Message" })}
          onPaste={onPaste}
          onChange={(event) => {
            const next = event.target.value.slice(0, DM_LIMITS.MESSAGE_MAX_LENGTH);
            setSpoilerRanges((prev) =>
              prev.flatMap((range) => {
                if (next.slice(range.start, range.end) === range.text) return [range];
                const nearby = next.indexOf(range.text, Math.max(0, range.start - 32));
                if (nearby !== -1) {
                  return [{ ...range, start: nearby, end: nearby + range.text.length }];
                }
                const anywhere = next.indexOf(range.text);
                if (anywhere === -1) return [];
                return [{ ...range, start: anywhere, end: anywhere + range.text.length }];
              }),
            );
            setValue(next);
            setDraft(
              conversationId,
              next,
              replyTarget?.id ?? null,
              deferredFiles,
              quoteIds,
            );
            if (next.trim()) startTyping();
            else stopTyping();
          }}
          onSelect={(event) => {
            const el = event.target as HTMLTextAreaElement;
            spoilerSelectionRef.current = {
              start: el.selectionStart ?? 0,
              end: el.selectionEnd ?? 0,
            };
          }}
          onKeyUp={(event) => {
            const el = event.target as HTMLTextAreaElement;
            spoilerSelectionRef.current = {
              start: el.selectionStart ?? 0,
              end: el.selectionEnd ?? 0,
            };
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
          className="min-h-[1.375rem] max-h-32 w-full flex-1 resize-none border-0 bg-transparent py-2 text-sm leading-5 text-content outline-none placeholder:text-content-faint"
        />
        <button
          type="button"
          disabled={
            !canQueue ||
            (isBlankMessageContent(value) &&
              spoilerRanges.length === 0 &&
              deferredFiles.length === 0 &&
                !pending.some((item) => item.status === "ready")) ||
            pending.some((item) => item.status === "uploading")
          }
          onClick={submit}
          className={composerSendButtonClass}
          aria-label={t("common.send")}
        >
          <Icon name="send" size={14} />
        </button>
      </div>
    </div>
  );
}
