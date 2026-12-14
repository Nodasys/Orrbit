import {
  applySpoilerRanges,
  DM_LIMITS,
  type DmMessageDTO,
  isBlankMessageContent,
  MEDIA_LIMITS,
  type MediaAttachmentDTO,
} from "@orrbit/shared";
import { useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import type { OfflineAttachmentPlaceholder } from "../../../../preload/bridge-types.js";
import { api } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { canSendMessages } from "../../lib/connection-send-policy.js";
import { composerInputClass, composerShellClass } from "../../lib/fieldStyles.js";
import { filesFromDataTransfer, isFileDrag } from "../../lib/file-drag.js";
import { offlineAccountId } from "../../lib/offline-account.js";
import { useAuthStore } from "../../store/auth.js";
import { useConnectionStore } from "../../store/connection.js";
import { useDmStore } from "../../store/dm.js";
import { ComposerAttachmentTray } from "../composer/ComposerAttachmentTray.js";
import {
  ComposerBanner,
  ComposerCharCount,
  ComposerSendButton,
  ComposerToolButton,
} from "../composer/ComposerChrome.js";
import { EmojiPickerPopover } from "../messages/EmojiPicker.js";
import { Icon } from "../ui/Icons.js";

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
  const quoteIds = useDmStore((s) => s.quoteIdsByConversation[conversationId] ?? EMPTY_QUOTE_IDS);
  const clearQuoteTargets = useDmStore((s) => s.clearQuoteTargets);
  const messages = useDmStore((s) => s.messagesByConversation[conversationId] ?? EMPTY_MESSAGES);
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
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [recentEmojis, setRecentEmojis] = useState<string[]>([]);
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
    void api
      .getUserEmojiUsage()
      .then((result) => setRecentEmojis(result.usage.map((item) => item.emoji)))
      .catch(() => undefined);
  }, []);

  // Only a conversation switch resets the composer: the draft changes on every keystroke.
  useEffect(() => {
    setValue(useDmStore.getState().draftsByConversation[conversationId]?.content ?? "");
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
        const ids = new Set(local?.attachmentPlaceholders?.map((item) => item.id) ?? []);
        setDeferredFiles(state.attachments.filter((item) => ids.has(item.id)));
      });
    }
  }, [conversationId]);

  useEffect(() => {
    setValue(draft?.content ?? "");
  }, [draft?.content]);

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

  useEffect(() => {
    return () => stopTyping();
  }, [stopTyping]);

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
          file.name.toLowerCase().startsWith("voice-") || file.type.startsWith("audio/webm");
        const session = await api.createMediaUploadSession({
          dmConversationId: conversationId,
          filename:
            isVoiceMessage && !file.name.startsWith("voice-") ? `voice-${file.name}` : file.name,
          mimeType: file.type || undefined,
          sizeBytes: file.size,
          sendAsDocument,
          spoiler: false,
          isVoiceMessage,
          idempotencyKey: `dm-${conversationId}-${localId}`,
          chunked: file.size > MEDIA_LIMITS.MAX_CHUNK_SIZE_BYTES,
        });
        const completed = await api.uploadMediaFile(
          session.id,
          file,
          (ratio) => {
            setPending((list) =>
              list.map((item) =>
                item.localId === localId
                  ? { ...item, progress: ratio, sessionId: session.id }
                  : item,
              ),
            );
          },
          undefined,
          session,
        );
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
  }, [incomingFiles, uploadFiles, onIncomingFilesConsumed]);

  const startTyping = () => {
    if (!typingRef.current) {
      typingRef.current = true;
      typingStart(conversationId);
    }
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = setTimeout(stopTyping, 2500);
  };

  const submit = () => {
    const content = applySpoilerRanges(value, spoilerRanges).trim();
    const readyAttachments = pending.filter((item) => item.status === "ready" && item.attachment);
    if (
      (isBlankMessageContent(content) &&
        readyAttachments.length === 0 &&
        deferredFiles.length === 0) ||
      !canQueue
    )
      return;
    if (pending.some((item) => item.status === "uploading")) return;
    if (content.length > DM_LIMITS.MESSAGE_MAX_LENGTH) return;

    sendMessage(conversationId, {
      content: isBlankMessageContent(content) ? "" : content,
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

  const insertAtCaret = (text: string) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = `${value.slice(0, start)}${text}${value.slice(end)}`;
    setValue(next);
    setDraft(conversationId, next, replyTarget?.id ?? null, deferredFiles, quoteIds);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + text.length, start + text.length);
    });
  };

  const sendDisabled =
    !canQueue ||
    (isBlankMessageContent(value) &&
      spoilerRanges.length === 0 &&
      deferredFiles.length === 0 &&
      !pending.some((item) => item.status === "ready")) ||
    pending.some((item) => item.status === "uploading") ||
    value.length > DM_LIMITS.MESSAGE_MAX_LENGTH;

  return (
    <div
      className="relative px-4 pb-4 pt-1"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {!canSendDetail && sendBlockedReason && (
        <p className="mb-2 flex items-start gap-1.5 px-1 text-[12px] text-content-faint">
          <Icon name="lock" size={13} className="mt-px shrink-0" />
          {sendBlockedReason === "e2ee_not_available" ? t("dm.e2eeUnavailable") : sendBlockedReason}
        </p>
      )}
      <div
        className={cn(composerShellClass, !canQueue && "opacity-70", dragOver && "border-brand/60")}
      >
        {replyTarget && (
          <ComposerBanner
            icon="reply"
            title={
              <Trans
                i18nKey="composer.replyingTo"
                values={{
                  author:
                    replyTarget.sender?.nickname ||
                    replyTarget.sender?.displayName ||
                    replyTarget.sender?.username ||
                    t("dm.unknownUser"),
                }}
                components={{ b: <span className="font-semibold text-content" /> }}
              />
            }
            onClose={() => setReplyTarget(conversationId, null)}
            closeLabel={t("composer.cancelReply")}
          >
            <p className="truncate text-[13px] text-content-faint">{replyTarget.content}</p>
          </ComposerBanner>
        )}
        {quoteIds.length > 0 && (
          <ComposerBanner
            icon="quote"
            title={t("dm.quotingCount", { count: quoteIds.length })}
            onClose={() => clearQuoteTargets(conversationId)}
          >
            {quoteIds.map((id) => {
              const msg = messages.find((m) => m.id === id);
              return (
                <p key={id} className="truncate text-[13px] text-content-faint">
                  {msg?.content || t("message.originalUnavailable")}
                </p>
              );
            })}
          </ComposerBanner>
        )}
        <ComposerAttachmentTray
          pending={pending}
          spoilersEnabled
          onUpdate={(localId, patch) =>
            setPending((list) =>
              list.map((entry) =>
                entry.localId === localId && patch.spoiler !== undefined
                  ? { ...entry, spoiler: patch.spoiler }
                  : entry,
              ),
            )
          }
          onRemove={(localId) => {
            const item = pending.find((entry) => entry.localId === localId);
            if (item?.sessionId && item.status === "uploading") {
              void api.cancelMediaUpload(item.sessionId).catch(() => undefined);
            }
            if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
            setPending((list) => list.filter((entry) => entry.localId !== localId));
            pendingCountRef.current = Math.max(0, pendingCountRef.current - 1);
          }}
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
                    const userId = useAuthStore.getState().user?.id;
                    const accountId = userId ? offlineAccountId(userId) : null;
                    if (accountId) {
                      void window.orrbit.offline.deleteFile(accountId, file.id);
                    }
                    setDeferredFiles((items) => {
                      const next = items.filter((item) => item.id !== file.id);
                      setDraft(conversationId, value, replyTarget?.id ?? null, next, quoteIds);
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
        {spoilerRanges.length > 0 && (
          <div className="flex flex-wrap gap-1 px-4 pt-3">
            {spoilerRanges.map((range) => (
              <span
                key={range.id}
                className="inline-flex max-w-full animate-pop-in items-center gap-1 rounded-full bg-bg-hover py-0.5 pl-2 pr-1 text-[11px] text-content-muted"
              >
                <Icon name="eyeOff" size={12} className="shrink-0 text-content-faint" />
                <span className="truncate">{range.text}</span>
                <button
                  type="button"
                  className="shrink-0 rounded-full p-0.5 text-content-faint hover:bg-bg-raised hover:text-content"
                  aria-label={t("composer.remove", { defaultValue: "Remove" })}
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
        <div className="px-4 pt-3">
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            disabled={!canQueue}
            placeholder={t("dm.composerPlaceholder")}
            aria-label={t("composer.messageInput", { defaultValue: "Message" })}
            onPaste={onPaste}
            onChange={(event) => {
              const next = event.target.value;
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
              setDraft(conversationId, next, replyTarget?.id ?? null, deferredFiles, quoteIds);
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
            className={composerInputClass}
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
              if (files.length) void uploadFiles(files);
            }}
          />
          <ComposerToolButton
            icon="paperclip"
            label={t("dm.attachFile")}
            disabled={!canQueue}
            onClick={() => fileInputRef.current?.click()}
          />
          <EmojiPickerPopover
            open={emojiOpen}
            onClose={() => setEmojiOpen(false)}
            mode="insert"
            recentEmojis={recentEmojis}
            onSelect={(emoji) => {
              insertAtCaret(emoji);
              setEmojiOpen(false);
            }}
          >
            <ComposerToolButton
              icon="smile"
              label={t("emoji.search")}
              active={emojiOpen}
              disabled={!canQueue}
              onClick={() => setEmojiOpen((open) => !open)}
            />
          </EmojiPickerPopover>
          <ComposerToolButton
            icon="eyeOff"
            label={t("dm.spoilerHint")}
            disabled={!canQueue}
            onMouseDown={(event) => event.preventDefault()}
            onClick={wrapSelectionAsSpoiler}
          />
          <div className="flex-1" />
          <ComposerCharCount length={value.length} max={DM_LIMITS.MESSAGE_MAX_LENGTH} />
          <ComposerSendButton disabled={sendDisabled} label={t("common.send")} onClick={submit} />
        </div>
        {dragOver && (
          <div
            className="pointer-events-none absolute inset-0 z-20 flex animate-fade-in items-center justify-center rounded-2xl border-2 border-dashed border-brand/70 bg-brand/10 backdrop-blur-[2px]"
            aria-hidden
          >
            <p className="animate-pop-in rounded-xl bg-bg-panel/95 px-4 py-3 text-sm font-medium text-content shadow-theme">
              {t("composer.dropFiles", { defaultValue: "Drop files to attach" })}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
