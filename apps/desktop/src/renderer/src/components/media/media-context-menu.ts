import type { MediaAttachmentDTO } from "@orrbit/shared";
import type { TFunction } from "i18next";
import { api } from "../../lib/api.js";
import { copyToClipboard } from "../../lib/clipboard.js";
import type { ContextMenuEntry } from "../../store/contextMenu.js";
import { downloadMediaAttachment, resolveDownloadVariant } from "./download-media.js";

export async function copyMediaBlob(
  attachment: MediaAttachmentDTO,
  kind: "optimized" | "original" = "optimized",
): Promise<void> {
  const variant = resolveDownloadVariant(attachment, kind);
  if (!variant) throw new Error("unavailable");
  const blob = await api.fetchMediaBlob(attachment.id, variant);
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    throw new Error("clipboard_unsupported");
  }
  const type = blob.type || "application/octet-stream";
  await navigator.clipboard.write([new ClipboardItem({ [type]: blob })]);
}

export async function copyMediaFilename(attachment: MediaAttachmentDTO): Promise<void> {
  const name = attachment.sanitizedFilename || attachment.originalFilename;
  const ok = await copyToClipboard(name);
  if (!ok) throw new Error("clipboard_unsupported");
}

export function buildMediaAttachmentMenu(params: {
  attachment: MediaAttachmentDTO;
  t: TFunction;
  onOpen?: () => void;
  onCopied?: () => void;
  onCopyFailed?: () => void;
  onDownloadFailed?: () => void;
}): ContextMenuEntry[] {
  const { attachment, t, onOpen, onCopied, onCopyFailed, onDownloadFailed } = params;
  const isImage = attachment.mediaCategory === "image" && !attachment.sendAsDocument;
  const hasOriginal = Boolean(attachment.urls.original);
  const items: ContextMenuEntry[] = [];

  if (onOpen) {
    items.push({
      type: "action",
      label: t("media.open"),
      onClick: onOpen,
    });
  }

  if (isImage) {
    items.push({
      type: "action",
      label: t("media.copyImage"),
      onClick: () => {
        void copyMediaBlob(attachment, "optimized")
          .then(() => onCopied?.())
          .catch(() => onCopyFailed?.());
      },
    });
  }

  items.push({
    type: "action",
    label: t("media.copyFilename"),
    onClick: () => {
      void copyMediaFilename(attachment)
        .then(() => onCopied?.())
        .catch(() => onCopyFailed?.());
    },
  });

  items.push({ type: "separator" });

  items.push({
    type: "action",
    label: t("media.download"),
    onClick: () => {
      void downloadMediaAttachment(attachment, "optimized").catch(() => onDownloadFailed?.());
    },
  });

  if (hasOriginal) {
    items.push({
      type: "action",
      label: t("media.downloadOriginal"),
      onClick: () => {
        void downloadMediaAttachment(attachment, "original").catch(() => onDownloadFailed?.());
      },
    });
  }

  return items;
}
