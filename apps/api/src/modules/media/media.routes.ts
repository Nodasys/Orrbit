import type { FastifyInstance } from "fastify";
import {
  completeChunkedUploadSchema,
  createMediaUploadSessionSchema,
  MEDIA_VARIANT_KINDS,
  type MediaVariantKind,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";
import { env } from "../../config/env.js";
import * as uploadService from "./upload.service.js";
import * as deliveryService from "./delivery.service.js";
import * as quotaService from "./quota.service.js";
import { retryAttachmentProcessing } from "./process.service.js";
import { prisma } from "../../lib/prisma.js";
import { toMediaAttachmentDTO } from "./media-mapper.js";
import { runMediaCleanup } from "./cleanup.service.js";
import { getStorageAdapter } from "./storage/index.js";
import { MEDIA_INLINE_SAFE_MIME } from "@orrbit/shared";

export async function mediaRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.post("/media/uploads", async (request) => {
    await enforceRateLimit(rateLimitKey("media-session", requireUser(request).id), 60, 60);
    const body = createMediaUploadSessionSchema.parse(request.body);
    return uploadService.createUploadSession(requireUser(request).id, body);
  });

  app.post("/media/uploads/:sessionId", async (request) => {
    await enforceRateLimit(rateLimitKey("media-upload", requireUser(request).id), 120, 60);
    const { sessionId } = request.params as { sessionId: string };
    const file = await request.file({
      limits: { fileSize: env.ATTACHMENTS_MAX_FILE_SIZE, files: 1 },
    });
    if (!file) throw new BadRequestError("Missing file");
    return uploadService.uploadSimpleFile(requireUser(request).id, sessionId, file);
  });

  app.put("/media/uploads/:sessionId/chunks/:chunkIndex", async (request) => {
    await enforceRateLimit(rateLimitKey("media-chunk", requireUser(request).id), 300, 60);
    const { sessionId, chunkIndex } = request.params as { sessionId: string; chunkIndex: string };
    const index = Number(chunkIndex);
    if (!Number.isInteger(index) || index < 0) throw new BadRequestError("Invalid chunk index");
    const file = await request.file({
      limits: { fileSize: env.ATTACHMENTS_MAX_FILE_SIZE, files: 1 },
    });
    if (!file) throw new BadRequestError("Missing chunk");
    return uploadService.uploadChunk(requireUser(request).id, sessionId, index, file);
  });

  app.post("/media/uploads/:sessionId/complete", async (request) => {
    const { sessionId } = request.params as { sessionId: string };
    const body = completeChunkedUploadSchema.parse(request.body ?? {});
    return uploadService.completeChunkedUpload(
      requireUser(request).id,
      sessionId,
      body.checksumSha256,
    );
  });

  app.delete("/media/uploads/:sessionId", async (request, reply) => {
    const { sessionId } = request.params as { sessionId: string };
    await uploadService.cancelUploadSession(requireUser(request).id, sessionId);
    return reply.code(204).send();
  });

  app.get("/media/uploads/:sessionId", async (request) => {
    const { sessionId } = request.params as { sessionId: string };
    const session = await prisma.mediaUploadSession.findFirst({
      where: { id: sessionId, uploaderId: requireUser(request).id },
      include: { mediaAttachment: true },
    });
    if (!session) throw new NotFoundError("Upload session not found");
    return {
      id: session.id,
      publicId: session.publicId,
      status: session.status,
      expectedSizeBytes: Number(session.expectedSizeBytes),
      receivedSizeBytes: Number(session.receivedSizeBytes),
      chunkSizeBytes: session.chunkSizeBytes,
      totalChunks: session.totalChunks,
      receivedChunkIndexes: session.receivedChunkIndexes,
      expiresAt: session.expiresAt.toISOString(),
      attachment: session.mediaAttachment
        ? toMediaAttachmentDTO(session.mediaAttachment)
        : null,
    };
  });

  app.get("/media/attachments/:attachmentId", async (request) => {
    const { attachmentId } = request.params as { attachmentId: string };
    const attachment = await deliveryService.assertCanAccessAttachment(
      requireUser(request).id,
      attachmentId,
    );
    return toMediaAttachmentDTO(attachment);
  });

  app.get("/media/attachments/:attachmentId/content", async (request, reply) => {
    const userId = requireUser(request).id;
    const { attachmentId } = request.params as { attachmentId: string };
    const query = request.query as { variant?: string };
    const variant = (query.variant ?? "primary") as MediaVariantKind;
    if (!(MEDIA_VARIANT_KINDS as readonly string[]).includes(variant)) {
      throw new BadRequestError("Invalid variant");
    }

    const attachment = await deliveryService.assertCanAccessAttachment(userId, attachmentId);
    const blobField =
      variant === "thumbnail"
        ? attachment.thumbnailBlobId
        : variant === "preview"
          ? attachment.previewBlobId
          : variant === "fullscreen"
            ? attachment.fullscreenBlobId
            : variant === "poster"
              ? attachment.posterBlobId
              : variant === "original"
                ? attachment.originalBlobId
                : variant === "compatibility"
                  ? attachment.compatibilityBlobId
                  : attachment.primaryBlobId;
    const blobId = blobField ?? attachment.primaryBlobId;
    if (!blobId) throw new NotFoundError("Media variant not ready");
    const blob = await prisma.mediaBlob.findFirst({ where: { id: blobId, deletedAt: null } });
    if (!blob) throw new NotFoundError("Media blob missing");

    const inline =
      MEDIA_INLINE_SAFE_MIME.has(blob.mimeType) &&
      !attachment.sendAsDocument &&
      !["document", "archive", "other"].includes(attachment.mediaCategory);
    const filename = attachment.sanitizedFilename.replace(/"/g, "");
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header(
      "Content-Disposition",
      `${inline ? "inline" : "attachment"}; filename="${filename}"`,
    );
    reply.header("Cache-Control", "private, max-age=3600");
    reply.header("Accept-Ranges", "bytes");
    reply.type(blob.mimeType);

    const storage = getStorageAdapter();
    const size = Number(blob.sizeBytes);
    const rangeHeader = request.headers.range;

    if (rangeHeader?.startsWith("bytes=")) {
      const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
      if (match) {
        const start = match[1] ? Number(match[1]) : 0;
        const end = match[2] ? Number(match[2]) : size - 1;
        if (start >= size || end >= size || start > end) {
          return reply.code(416).header("Content-Range", `bytes */${size}`).send();
        }
        const obj = await storage.getObjectRange(blob.storageKey, start, end);
        return reply
          .code(206)
          .header("Content-Range", `bytes ${start}-${end}/${size}`)
          .header("Content-Length", String(end - start + 1))
          .send(obj.body);
      }
    }

    const obj = await storage.getObject(blob.storageKey);
    return reply.header("Content-Length", String(size)).send(obj.body);
  });

  app.post("/media/attachments/:attachmentId/retry", async (request) => {
    const { attachmentId } = request.params as { attachmentId: string };
    await retryAttachmentProcessing(attachmentId, requireUser(request).id);
    const attachment = await deliveryService.assertCanAccessAttachment(
      requireUser(request).id,
      attachmentId,
    );
    return toMediaAttachmentDTO(attachment);
  });

  app.get("/media/quota", async (request) => {
    return quotaService.getQuotaForUser(requireUser(request).id);
  });

  app.get("/media/metrics", async (request) => {
    return quotaService.getStorageMetrics(requireUser(request).id);
  });

  app.post("/media/admin/cleanup", async (request) => {
    await enforceRateLimit(rateLimitKey("media-cleanup", requireUser(request).id), 5, 3600);
    return runMediaCleanup();
  });
}
