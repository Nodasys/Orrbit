import type { MediaAttachmentDTO, MediaVariantKind } from "@orrbit/shared";
import { api } from "../../lib/api.js";

export type DownloadKind = "optimized" | "original";

export function resolveDownloadVariant(
  attachment: MediaAttachmentDTO,
  kind: DownloadKind,
): MediaVariantKind | null {
  if (kind === "original") {
    if (!attachment.urls.original) return null;
    return "original";
  }
  if (attachment.urls.primary) return "primary";
  if (attachment.urls.preview) return "preview";
  if (attachment.urls.fullscreen) return "fullscreen";
  if (attachment.urls.original) return "original";
  return null;
}

export async function downloadMediaAttachment(
  attachment: MediaAttachmentDTO,
  kind: DownloadKind = "optimized",
): Promise<void> {
  const variant = resolveDownloadVariant(attachment, kind);
  if (!variant) {
    throw new Error("unavailable");
  }
  const blob = await api.fetchMediaBlob(attachment.id, variant, "user");
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = attachment.sanitizedFilename || attachment.originalFilename || "download";
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
