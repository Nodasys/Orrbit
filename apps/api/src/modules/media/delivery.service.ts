import type { MediaVariantKind } from "@orrbit/shared";
import { MEDIA_INLINE_SAFE_MIME } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { requireActiveDmMember } from "../dm/dm-access.js";
import { requireChannelAccess } from "../../lib/permissions.js";
import { getStorageAdapter } from "./storage/index.js";
import type { FastifyReply } from "fastify";
import { pipeline } from "node:stream/promises";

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
    where: { id: attachmentId, deletedAt: null },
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

  // Unlinked uploads: only the uploader may access until attached to a message.
  if (attachment.uploaderId !== userId) {
    throw new ForbiddenError("Not allowed to access this attachment");
  }
  return attachment;
}

export async function streamAttachmentVariant(
  userId: string,
  attachmentId: string,
  variant: MediaVariantKind,
  reply: FastifyReply,
  rangeHeader?: string,
): Promise<void> {
  const attachment = await assertCanAccessAttachment(userId, attachmentId);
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

  const dispositionType = inline ? "inline" : "attachment";
  const filename = attachment.sanitizedFilename.replace(/"/g, "");

  reply.header("Content-Type", blob.mimeType);
  reply.header("X-Content-Type-Options", "nosniff");
  reply.header("Content-Disposition", `${dispositionType}; filename="${filename}"`);
  reply.header("Cache-Control", "private, max-age=3600");
  reply.header("Accept-Ranges", "bytes");

  const size = Number(blob.sizeBytes);

  if (rangeHeader?.startsWith("bytes=")) {
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Number(match[2]) : size - 1;
      if (start >= size || end >= size || start > end) {
        reply.code(416).header("Content-Range", `bytes */${size}`);
        return;
      }
      const obj = await storage.getObjectRange(blob.storageKey, start, end);
      reply.code(206);
      reply.header("Content-Range", `bytes ${start}-${end}/${size}`);
      reply.header("Content-Length", String(end - start + 1));
      await pipeline(obj.body, reply.raw);
      return;
    }
  }

  const obj = await storage.getObject(blob.storageKey);
  reply.header("Content-Length", String(size));
  await pipeline(obj.body, reply.raw);
}
