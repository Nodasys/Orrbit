import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MediaAttachmentDTO } from "@orrbit/shared";
import { useAuthenticatedMediaUrl } from "./useAuthenticatedMediaUrl.js";
import { ImageViewer } from "./ImageViewer.js";
import { OrrbitVideoPlayer } from "./OrrbitVideoPlayer.js";
import { downloadMediaAttachment } from "./download-media.js";
import { buildMediaAttachmentMenu } from "./media-context-menu.js";
import { openContextMenu } from "../context-menu/ContextMenu.js";
import { useToastStore } from "../../store/toast.js";
import { cn } from "../../lib/cn.js";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(ms: number | null): string {
  if (!ms) return "";
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** @deprecated Prefer ImageViewer — kept as alias for existing imports. */
export { ImageViewer as MediaImageLightbox };

export function DmMediaAttachments({
  attachments,
  invert,
}: {
  attachments: MediaAttachmentDTO[];
  invert?: boolean;
}) {
  const { t } = useTranslation();
  const images = attachments.filter((item) => item.mediaCategory === "image" && !item.sendAsDocument);
  const others = attachments.filter((item) => !(item.mediaCategory === "image" && !item.sendAsDocument));
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  if (attachments.length === 0) return null;

  return (
    <div className="mt-2 space-y-2">
      {images.length > 0 && (
        <div
          className={cn(
            "grid gap-1",
            images.length === 1 ? "grid-cols-1" : "grid-cols-2",
          )}
        >
          {images.map((item, index) => (
            <MediaImageThumb
              key={item.id}
              attachment={item}
              onOpen={() => setLightboxIndex(index)}
            />
          ))}
        </div>
      )}
      {others.map((item) => (
        <MediaFileCard key={item.id} attachment={item} invert={invert} />
      ))}
      {lightboxIndex != null && (
        <ImageViewer
          attachments={images}
          index={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onIndexChange={setLightboxIndex}
        />
      )}
      {attachments.some(
        (item) =>
          (item.status === "processing" || item.status === "queued") &&
          item.mediaCategory !== "image",
      ) && (
        <p className={cn("text-[11px]", invert ? "text-white/70" : "text-content-faint")}>
          {t("dm.mediaProcessing", { defaultValue: "Processing media…" })}
        </p>
      )}
    </div>
  );
}

function MediaImageThumb({
  attachment,
  onOpen,
}: {
  attachment: MediaAttachmentDTO;
  onOpen: () => void;
}) {
  const [spoilerRevealed, setSpoilerRevealed] = useState(!attachment.isSpoiler);
  const variant = attachment.urls.preview
    ? "preview"
    : attachment.urls.thumbnail
      ? "thumbnail"
      : attachment.urls.original
        ? "original"
        : "primary";
  const canShow = Boolean(
    attachment.urls.preview ||
      attachment.urls.thumbnail ||
      attachment.urls.primary ||
      attachment.urls.original,
  );
  const { url, loading } = useAuthenticatedMediaUrl(attachment.id, variant, canShow);
  const ratio =
    attachment.width && attachment.height
      ? `${attachment.width} / ${attachment.height}`
      : "4 / 3";

  const { t } = useTranslation();
  const pushToast = useToastStore((s) => s.push);

  return (
    <button
      type="button"
      onClick={() => {
        if (attachment.isSpoiler && !spoilerRevealed) {
          setSpoilerRevealed(true);
          return;
        }
        onOpen();
      }}
      onContextMenu={(event) => {
        openContextMenu(
          event,
          buildMediaAttachmentMenu({
            attachment,
            t,
            onOpen,
            onCopied: () => pushToast(t("media.copied"), "success"),
            onCopyFailed: () => pushToast(t("media.copyFailed"), "error"),
            onDownloadFailed: () => pushToast(t("media.downloadFailed"), "error"),
          }),
        );
      }}
      className="relative overflow-hidden rounded-md bg-black/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
      style={{ aspectRatio: ratio, maxHeight: 280 }}
      aria-label={attachment.isSpoiler && !spoilerRevealed ? "Spoiler" : undefined}
    >
      {url ? (
        <img
          src={url}
          alt=""
          className={cn(
            "h-full w-full object-cover",
            attachment.isSpoiler && !spoilerRevealed && "scale-110 blur-2xl",
          )}
          loading="lazy"
        />
      ) : (
        <div className="flex h-full min-h-[120px] items-center justify-center text-[11px] text-content-faint">
          {loading || !canShow ? "…" : "Image"}
        </div>
      )}
      {attachment.isSpoiler && !spoilerRevealed && (
        <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-[11px] font-medium text-white">
          {t("dm.spoilerTap", { defaultValue: "Spoiler — tap to reveal" })}
        </span>
      )}
    </button>
  );
}

function MediaFileCard({
  attachment,
  invert,
}: {
  attachment: MediaAttachmentDTO;
  invert?: boolean;
}) {
  const { t } = useTranslation();
  const pushToast = useToastStore((s) => s.push);
  const download = useCallback(async () => {
    try {
      await downloadMediaAttachment(attachment, "optimized");
    } catch {
      pushToast(t("media.downloadFailed"), "error");
    }
  }, [attachment, pushToast, t]);

  if (attachment.mediaCategory === "video") {
    return <OrrbitVideoPlayer attachment={attachment} />;
  }
  if (attachment.mediaCategory === "audio" || attachment.mediaCategory === "voice") {
    return <MediaAudioPlayer attachment={attachment} />;
  }

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-md border px-3 py-2",
        invert ? "border-white/20 bg-white/10 text-white" : "border-border bg-bg-panel text-content",
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{attachment.originalFilename}</p>
        <p className={cn("text-[11px]", invert ? "text-white/70" : "text-content-faint")}>
          {attachment.fileExtension.toUpperCase()} ·{" "}
          {formatBytes(attachment.optimizedSizeBytes ?? attachment.originalSizeBytes)}
          {attachment.pageCount ? ` · ${attachment.pageCount} pages` : ""}
          {attachment.hasMacros ? ` · ${t("dm.macrosWarning", { defaultValue: "macros" })}` : ""}
        </p>
      </div>
      <button
        type="button"
        onClick={() => void download()}
        className={cn(
          "rounded px-2 py-1 text-[11px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand",
          invert ? "bg-white/15 hover:bg-white/25" : "bg-bg-hover hover:bg-bg-raised",
        )}
      >
        {t("common.download", { defaultValue: "Download" })}
      </button>
    </div>
  );
}

function MediaAudioPlayer({ attachment }: { attachment: MediaAttachmentDTO }) {
  const { t } = useTranslation();
  const canPlay = Boolean(attachment.urls.primary || attachment.urls.original);
  const { url } = useAuthenticatedMediaUrl(
    attachment.id,
    attachment.urls.primary ? "primary" : "original",
    canPlay,
  );
  const waveform = attachment.waveform ?? [];
  return (
    <div className="rounded-md border border-border bg-bg-panel px-3 py-2">
      <div className="mb-2 flex h-8 items-end gap-0.5">
        {waveform.map((value, index) => (
          <span
            key={index}
            className="w-1 rounded-sm bg-brand/70"
            style={{ height: `${Math.max(8, value * 100)}%` }}
          />
        ))}
      </div>
      {url ? (
        <audio controls preload="metadata" src={url} className="w-full" />
      ) : (
        <p className="text-[11px] text-content-faint">
          {canPlay ? t("media.videoLoading") : t("media.videoProcessing")}
        </p>
      )}
      <p className="mt-1 text-[10px] text-content-faint">{formatDuration(attachment.durationMs)}</p>
    </div>
  );
}
