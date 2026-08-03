import type { MediaVariantKind } from "@orrbit/shared";
import { MEDIA_INLINE_SAFE_MIME } from "@orrbit/shared";
import type { FastifyReply } from "fastify";
import { ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { increment } from "../../lib/metrics.js";
import { requireChannelAccess } from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { enforceDualRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { requireActiveDmMember } from "../dm/dm-access.js";
import { parseByteRange } from "./delivery-policy.js";
import { getStorageAdapter } from "./storage/index.js";

const VARIANT_FIELD: Record<
  MediaVariantKind,
  | "primaryBlobId"
  | "thumbnailBlobId"
  | "previewBlobId"
  | "fullscreenBlobId"
  | "posterBlobId"
  | "originalBlobId"
  | "compatibilityBlobId"
> = {
  primary: "primaryBlobId",
  thumbnail: "thumbnailBlobId",
  preview: "previewBlobId",
  fullscreen: "fullscreenBlobId",
  poster: "posterBlobId",
  original: "originalBlobId",
  compatibility: "compatibilityBlobId",
};

export async function assertCanAccessAttachment(userId: string, attachmentId: string) {
  const attachment = await prisma.mediaAttachment.findFirst({
    where: {
      id: attachmentId,
      deletedAt: null,
      retentionState: { not: "deleted" },
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
  });
  if (!attachment) throw new NotFoundError("Attachment not found");

  if (attachment.dmConversationId) {
    await requireActiveDmMember(userId, attachment.dmConversationId);
    return attachment;
  }

  if (attachment.channelId) {
    await requireChannelAccess(userId, attachment.channelId);
    return attachment;
  }

  const channelLink = await prisma.mediaMessageLink.findFirst({
    where: { mediaAttachmentId: attachmentId, channelMessageId: { not: null } },
    select: { channelMessage: { select: { channelId: true } } },
  });
  if (channelLink?.channelMessage?.channelId) {
    await requireChannelAccess(userId, channelLink.channelMessage.channelId);
    return attachment;
  }

  const dmLink = await prisma.mediaMessageLink.findFirst({
    where: { mediaAttachmentId: attachmentId, dmMessageId: { not: null } },
    select: { dmMessage: { select: { conversationId: true } } },
  });
  if (dmLink?.dmMessage?.conversationId) {
    await requireActiveDmMember(userId, dmLink.dmMessage.conversationId);
    return attachment;
  }

  // Unlinked uploads: only the uploader may access until attached to a message.
  if (attachment.uploaderId !== userId) {
    throw new ForbiddenError("Not allowed to access this attachment");
  }
  return attachment;
}

function safeContentDisposition(filename: string, inline: boolean): string {
  const ascii =
    filename
      .replace(/[^\x20-\x7e]/g, "_")
      .replace(/["\\\r\n]/g, "_")
      .slice(0, 150) || "file";
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export async function streamAttachmentVariant(
  userId: string,
  attachmentId: string,
  variant: MediaVariantKind,
  reply: FastifyReply,
  rangeHeader?: string,
): Promise<void> {
  const attachment = await assertCanAccessAttachment(userId, attachmentId);
  if (
    attachment.status !== "ready" ||
    attachment.retentionState !== "active" ||
    attachment.scanStatus === "rejected" ||
    attachment.scanStatus === "quarantined"
  ) {
    throw new NotFoundError("Media is not available for download");
  }
  const field = VARIANT_FIELD[variant] ?? "primaryBlobId";
  let blobId = attachment[field] as string | null;
  if (!blobId) blobId = attachment.primaryBlobId;
  if (!blobId) throw new NotFoundError("Media variant not ready");

  const blob = await prisma.mediaBlob.findFirst({
    where: { id: blobId, deletedAt: null },
  });
  if (!blob) throw new NotFoundError("Media blob missing");

  const storage = getStorageAdapter();
  const inline =
    MEDIA_INLINE_SAFE_MIME.has(blob.mimeType) &&
    !attachment.sendAsDocument &&
    attachment.mediaCategory !== "document" &&
    attachment.mediaCategory !== "archive" &&
    attachment.mediaCategory !== "other";

  reply.header("Content-Type", blob.mimeType);
  reply.header("X-Content-Type-Options", "nosniff");
  reply.header("Content-Disposition", safeContentDisposition(attachment.sanitizedFilename, inline));
  reply.header("Cache-Control", "private, no-store");
  reply.header("Accept-Ranges", "bytes");

  const size = Number(blob.sizeBytes);
  const range = parseByteRange(rangeHeader, size);
  const responseBytes = range && range !== "invalid" ? range.end - range.start + 1 : size;
  await enforceDualRateLimit(
    rateLimitKey("media-download", userId),
    { limit: 120, windowSeconds: 60 },
    { limit: 4_096, windowSeconds: 3_600 },
    "MEDIA_DOWNLOAD_RATE_LIMITED",
    Math.max(1, Math.ceil(responseBytes / 1_048_576)),
  );
  increment("orrbit_media_download_bytes_total", undefined, responseBytes);

  if (range === "invalid") {
    reply.code(416).header("Content-Range", `bytes */${size}`).send();
    return;
  }
  if (range) {
    const obj = await storage.getObjectRange(blob.storageKey, range.start, range.end);
    reply.code(206);
    reply.header("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
    reply.header("Content-Length", String(range.end - range.start + 1));
    reply.send(obj.body);
    return;
  }

  const obj = await storage.getObject(blob.storageKey);
  reply.header("Content-Length", String(size));
  reply.send(obj.body);
}
