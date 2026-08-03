import type { MediaAttachmentDTO, TemporaryPolicyDTO } from "@orrbit/shared";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { useToastStore } from "../../store/toast.js";
import { SmartImageGallery } from "../composer/SmartImageGallery.js";
import { ViewOnceMediaPlaceholder } from "../composer/ViewOnceMediaPlaceholder.js";
import { isVoiceLikeAttachment, VoiceMessagePlayer } from "../composer/VoiceMessagePlayer.js";
import { AttachmentRichCard } from "./AttachmentRichCard.js";
import { downloadMediaAttachment } from "./download-media.js";
import { ImageViewer } from "./ImageViewer.js";
import { OrrbitVideoPlayer } from "./OrrbitVideoPlayer.js";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** @deprecated Prefer ImageViewer — kept as alias for existing imports. */
export const MediaImageLightbox = ImageViewer;

export function DmMediaAttachments({
  attachments,
  invert,
  temporary,
}: {
  attachments: MediaAttachmentDTO[];
  invert?: boolean;
  temporary?: TemporaryPolicyDTO | null;
}) {
  const { t } = useTranslation();
  const [unlocked, setUnlocked] = useState(
    !temporary || temporary.kind !== "view_once" || temporary.viewerHasOpened,
  );
  const images = attachments.filter(
    (item) => item.mediaCategory === "image" && !item.sendAsDocument,
  );
  const others = attachments.filter(
    (item) => !(item.mediaCategory === "image" && !item.sendAsDocument),
  );

  if (attachments.length === 0) return null;

  if (temporary && temporary.kind === "view_once" && !unlocked) {
    return (
      <div className="mt-2">
        <ViewOnceMediaPlaceholder policy={temporary} onOpened={() => setUnlocked(true)} />
      </div>
    );
  }

  if (temporary && (temporary.state === "expired" || temporary.state === "deleted")) {
    return (
      <div className="mt-2 rounded-md border border-border bg-bg-panel px-3 py-3 text-[12px] text-content-faint">
        {t("composer.temporaryExpired", { defaultValue: "Temporary media expired" })}
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-2">
      {images.length > 0 && <SmartImageGallery images={images} maxVisible={4} />}
      {others.map((item) => (
        <MediaFileCard key={item.id} attachment={item} invert={invert} />
      ))}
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

  if (isVoiceLikeAttachment(attachment)) {
    return <VoiceMessagePlayer attachment={attachment} invert={invert} />;
  }
  if (attachment.mediaCategory === "video") {
    return <OrrbitVideoPlayer attachment={attachment} />;
  }

  if (
    attachment.mediaCategory === "document" ||
    attachment.mediaCategory === "archive" ||
    attachment.mediaCategory === "other" ||
    attachment.sendAsDocument
  ) {
    return <AttachmentRichCard attachment={attachment} invert={invert} />;
  }

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-md border px-3 py-2",
        invert
          ? "border-white/20 bg-white/10 text-white"
          : "border-border bg-bg-panel text-content",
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
