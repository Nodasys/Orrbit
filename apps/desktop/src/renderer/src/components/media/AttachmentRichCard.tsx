import type { MediaAttachmentDTO } from "@orrbit/shared";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDataSaver } from "../../hooks/useDataSaver.js";
import { api } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { useToastStore } from "../../store/toast.js";
import { Icon } from "../ui/Icons.js";
import { downloadMediaAttachment } from "./download-media.js";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AttachmentRichCard({
  attachment,
  invert,
  selected,
  onToggleSelect,
}: {
  attachment: MediaAttachmentDTO;
  invert?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
}) {
  const { t } = useTranslation();
  const pushToast = useToastStore((s) => s.push);
  const { prefs, active } = useDataSaver();
  const [expanded, setExpanded] = useState(false);
  const [excerpt, setExcerpt] = useState<string | null>(null);
  const size = attachment.optimizedSizeBytes ?? attachment.originalSizeBytes;
  const needsConfirm = prefs.confirmLargeDownloads && size >= prefs.largeDownloadThresholdBytes;

  const download = useCallback(async () => {
    if (needsConfirm || active) {
      const ok = window.confirm(
        t("media.confirmLargeDownload", {
          defaultValue: `Download {{name}} ({{size}})?`,
          name: attachment.originalFilename,
          size: formatBytes(size),
        }),
      );
      if (!ok) return;
    }
    try {
      await downloadMediaAttachment(attachment, "optimized");
    } catch {
      pushToast(t("media.downloadFailed"), "error");
    }
  }, [attachment, needsConfirm, active, pushToast, size, t]);

  const loadExcerpt = async () => {
    if (!prefs.showDocumentPreviews) return;
    setExpanded(true);
    if (excerpt != null) return;
    try {
      const res = await api.getAttachmentExcerpt(attachment.id);
      setExcerpt(res.excerpt || t("media.noExcerpt", { defaultValue: "No preview text" }));
    } catch {
      setExcerpt(t("media.excerptFailed", { defaultValue: "Preview unavailable" }));
    }
  };

  const statusLabel = () => {
    if (attachment.searchIndexStatus === "ready") {
      return t("media.searchReady", { defaultValue: "Searchable" });
    }
    if (
      attachment.textExtractStatus === "queued" ||
      attachment.textExtractStatus === "extracting" ||
      attachment.searchIndexStatus === "indexing"
    ) {
      return t("media.indexing", { defaultValue: "Indexing…" });
    }
    if (attachment.textExtractStatus === "unsupported") {
      return t("media.previewUnsupported", { defaultValue: "Download only" });
    }
    if (attachment.textExtractStatus === "failed") {
      return t("media.indexFailed", { defaultValue: "Index failed" });
    }
    return attachment.fileExtension.toUpperCase();
  };

  return (
    <div
      className={cn(
        "rounded-md border px-3 py-2",
        invert
          ? "border-white/20 bg-white/10 text-white"
          : "border-border bg-bg-panel text-content",
        selected && "ring-2 ring-brand",
      )}
    >
      <div className="flex items-start gap-3">
        {onToggleSelect && (
          <input
            type="checkbox"
            checked={Boolean(selected)}
            onChange={onToggleSelect}
            className="mt-1"
            aria-label={t("media.selectAttachment", { defaultValue: "Select attachment" })}
          />
        )}
        <div
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[10px] font-semibold uppercase",
            invert ? "bg-white/15" : "bg-bg-hover text-content-muted",
          )}
        >
          {attachment.fileExtension.slice(0, 4) || <Icon name="folder" size={14} />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{attachment.originalFilename}</p>
          <p className={cn("text-[11px]", invert ? "text-white/70" : "text-content-faint")}>
            {formatBytes(size)}
            {attachment.pageCount ? ` · ${attachment.pageCount} pages` : ""}
            {attachment.sheetCount ? ` · ${attachment.sheetCount} sheets` : ""}
            {attachment.slideCount ? ` · ${attachment.slideCount} slides` : ""}
            {attachment.archiveEntryCount != null ? ` · ${attachment.archiveEntryCount} files` : ""}
            {attachment.hasMacros ? ` · ${t("dm.macrosWarning", { defaultValue: "macros" })}` : ""}
            {` · ${statusLabel()}`}
          </p>
          {attachment.previewExcerpt && prefs.showDocumentPreviews && !expanded && (
            <p
              className={cn(
                "mt-1 line-clamp-2 text-[11px]",
                invert ? "text-white/60" : "text-content-muted",
              )}
            >
              {attachment.previewExcerpt}
            </p>
          )}
          {expanded && excerpt != null && (
            <pre
              className={cn(
                "mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded px-2 py-1 text-[11px]",
                invert ? "bg-overlay/20" : "bg-bg-raised",
              )}
            >
              {excerpt}
            </pre>
          )}
        </div>
        <div className="flex shrink-0 flex-col gap-1">
          {(attachment.mediaCategory === "document" ||
            attachment.mediaCategory === "archive" ||
            attachment.mediaCategory === "other") &&
            prefs.showDocumentPreviews && (
              <button
                type="button"
                onClick={() => void loadExcerpt()}
                className={cn(
                  "rounded px-2 py-1 text-[11px]",
                  invert ? "bg-white/15 hover:bg-white/25" : "bg-bg-hover hover:bg-bg-raised",
                )}
              >
                {t("media.preview", { defaultValue: "Preview" })}
              </button>
            )}
          <button
            type="button"
            onClick={() => void download()}
            className={cn(
              "rounded px-2 py-1 text-[11px]",
              invert ? "bg-white/15 hover:bg-white/25" : "bg-bg-hover hover:bg-bg-raised",
            )}
          >
            {t("common.download", { defaultValue: "Download" })}
            {active ? ` · ${formatBytes(size)}` : ""}
          </button>
        </div>
      </div>
    </div>
  );
}
