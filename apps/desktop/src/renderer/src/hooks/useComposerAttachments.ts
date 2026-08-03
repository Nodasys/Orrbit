import {
  type ComposerCapabilitiesDTO,
  MEDIA_LIMITS,
  type MediaAttachmentDTO,
  type TemporaryPolicyInput,
} from "@orrbit/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api.js";

export type PendingAttachmentStatus =
  | "preparing"
  | "uploading"
  | "uploaded"
  | "processing"
  | "ready"
  | "failed"
  | "cancelled";

export interface PendingAttachment {
  localId: string;
  file: File;
  progress: number;
  status: PendingAttachmentStatus;
  error?: string;
  attachment?: MediaAttachmentDTO;
  sessionId?: string;
  previewUrl?: string;
  spoiler: boolean;
  sendAsDocument: boolean;
  caption: string;
  isVoiceMessage: boolean;
}

export interface ComposerTarget {
  channelId?: string;
  dmConversationId?: string;
}

export function useComposerAttachments(
  target: ComposerTarget,
  options?: {
    blocked?: boolean;
    capabilities?: ComposerCapabilitiesDTO | null;
  },
) {
  const [pending, setPending] = useState<PendingAttachment[]>([]);
  const pendingCountRef = useRef(0);
  const taskbarIdsRef = useRef(new Set<string>());
  const blocked = options?.blocked ?? false;
  const maxFiles = options?.capabilities?.maxFilesPerMessage ?? MEDIA_LIMITS.MAX_FILES_PER_MESSAGE;

  useEffect(() => {
    pendingCountRef.current = pending.length;
  }, [pending.length]);

  useEffect(() => {
    const large = pending.filter((item) => item.file.size >= 10 * 1024 * 1024);
    const current = new Set(large.map((item) => item.localId));
    for (const id of taskbarIdsRef.current) {
      if (!current.has(id)) void window.orrbit.desktop.setTransferProgress(id, null);
    }
    for (const item of large) {
      void window.orrbit.desktop.setTransferProgress(
        item.localId,
        item.status === "uploading" || item.status === "preparing"
          ? {
              transferred: Math.round(item.file.size * item.progress),
              total: item.file.size,
              state: "normal",
            }
          : item.status === "failed"
            ? { transferred: item.file.size * item.progress, total: item.file.size, state: "error" }
            : null,
      );
    }
    taskbarIdsRef.current = current;
  }, [pending]);

  useEffect(() => {
    return () => {
      for (const id of taskbarIdsRef.current) {
        void window.orrbit.desktop.setTransferProgress(id, null);
      }
    };
  }, []);

  const clearPending = useCallback(() => {
    setPending((list) => {
      for (const item of list) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
      return [];
    });
    pendingCountRef.current = 0;
  }, []);

  useEffect(() => {
    clearPending();
  }, [clearPending]);

  const uploadFiles = useCallback(
    async (
      files: File[],
      opts?: { sendAsDocument?: boolean; isVoiceMessage?: boolean; spoiler?: boolean },
    ) => {
      if (blocked || files.length === 0) return;
      const remaining = maxFiles - pendingCountRef.current;
      if (remaining <= 0) return;
      const slice = files.slice(0, remaining);
      pendingCountRef.current += slice.length;

      for (const file of slice) {
        const localId = crypto.randomUUID();
        const previewUrl = file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined;
        const sendAsDocument = opts?.sendAsDocument ?? false;
        const isVoiceMessage = opts?.isVoiceMessage ?? false;
        const spoiler = opts?.spoiler ?? false;

        setPending((list) => [
          ...list,
          {
            localId,
            file,
            progress: 0,
            status: "uploading",
            previewUrl,
            spoiler,
            sendAsDocument,
            caption: "",
            isVoiceMessage,
          },
        ]);

        try {
          const session = await api.createMediaUploadSession({
            channelId: target.channelId,
            dmConversationId: target.dmConversationId,
            filename: isVoiceMessage
              ? file.name.startsWith("voice-")
                ? file.name
                : `voice-${file.name}`
              : file.name,
            mimeType: file.type || undefined,
            sizeBytes: file.size,
            sendAsDocument,
            spoiler,
            isVoiceMessage,
            idempotencyKey: `cmp-${target.channelId ?? target.dmConversationId}-${localId}`,
            chunked: Boolean(
              options?.capabilities?.chunkedUploadsEnabled &&
                file.size > MEDIA_LIMITS.MAX_CHUNK_SIZE_BYTES,
            ),
          });
          const completed = await api.uploadMediaFile(
            session.id,
            file,
            (ratio) => {
              setPending((list) =>
                list.map((item) =>
                  item.localId === localId
                    ? { ...item, progress: ratio, sessionId: session.id, status: "uploading" }
                    : item,
                ),
              );
            },
            undefined,
            session,
          );
          if (!completed.attachment) throw new Error("Upload produced no attachment");
          const ready =
            completed.attachment.status === "ready" ||
            completed.attachment.status === "queued" ||
            completed.attachment.status === "processing";
          setPending((list) =>
            list.map((item) =>
              item.localId === localId
                ? {
                    ...item,
                    progress: 1,
                    status:
                      completed.attachment!.status === "ready"
                        ? "ready"
                        : completed.attachment!.status === "queued" ||
                            completed.attachment!.status === "processing"
                          ? "processing"
                          : "failed",
                    error: ready
                      ? undefined
                      : (completed.attachment!.processingError ?? "File is unavailable"),
                    attachment: completed.attachment!,
                    sessionId: session.id,
                  }
                : item,
            ),
          );
          if (!ready) {
            /* processing continues via socket updates */
          }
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
    },
    [
      blocked,
      maxFiles,
      options?.capabilities?.chunkedUploadsEnabled,
      target.channelId,
      target.dmConversationId,
    ],
  );

  const remove = useCallback((localId: string) => {
    setPending((list) => {
      const next = list.filter((item) => {
        if (item.localId === localId && item.previewUrl) {
          URL.revokeObjectURL(item.previewUrl);
        }
        return item.localId !== localId;
      });
      pendingCountRef.current = next.length;
      return next;
    });
  }, []);

  const retry = useCallback(
    (localId: string) => {
      const item = pending.find((p) => p.localId === localId);
      if (!item) return;
      remove(localId);
      void uploadFiles([item.file], {
        sendAsDocument: item.sendAsDocument,
        isVoiceMessage: item.isVoiceMessage,
        spoiler: item.spoiler,
      });
    },
    [pending, remove, uploadFiles],
  );

  const reorder = useCallback((fromIndex: number, toIndex: number) => {
    setPending((list) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= list.length ||
        toIndex >= list.length ||
        fromIndex === toIndex
      ) {
        return list;
      }
      const next = [...list];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved!);
      return next;
    });
  }, []);

  const updateItem = useCallback(
    (
      localId: string,
      patch: Partial<Pick<PendingAttachment, "spoiler" | "sendAsDocument" | "caption">>,
    ) => {
      setPending((list) =>
        list.map((item) => (item.localId === localId ? { ...item, ...patch } : item)),
      );
    },
    [],
  );

  const readyAttachments = pending.filter(
    (item) =>
      (item.status === "ready" || item.status === "processing" || item.status === "uploaded") &&
      item.attachment,
  );
  const hasUploading = pending.some(
    (item) => item.status === "uploading" || item.status === "preparing",
  );
  const hasFailed = pending.some((item) => item.status === "failed");

  return {
    pending,
    uploadFiles,
    remove,
    retry,
    reorder,
    updateItem,
    clearPending,
    readyAttachments,
    hasUploading,
    hasFailed,
    attachmentIds: readyAttachments.map((item) => item.attachment!.id),
    attachmentSpoilers: readyAttachments.map((item) => item.spoiler),
    captions: readyAttachments.map((item) => item.caption || null),
  };
}

export type ScheduleDraft = {
  scheduledFor: string;
  timezone: string;
} | null;

export type TemporaryDraft = TemporaryPolicyInput | null;
