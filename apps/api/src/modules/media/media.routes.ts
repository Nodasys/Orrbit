import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CLIENT_CAPABILITIES,
  completeChunkedUploadSchema,
  createMediaUploadSessionSchema,
  MEDIA_LIMITS,
  MEDIA_VARIANT_KINDS,
  type MediaVariantKind,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { enforceDualRateLimit, enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";
import { env } from "../../config/env.js";
import * as uploadService from "./upload.service.js";
import * as deliveryService from "./delivery.service.js";
import * as quotaService from "./quota.service.js";
import { retryAttachmentProcessing } from "./process.service.js";
import { prisma } from "../../lib/prisma.js";
import { toMediaAttachmentDTO } from "./media-mapper.js";
import { assertClientCapability, clientDescriptorFromHeaders } from "../compatibility/compatibility.service.js";
import { isFeatureEnabled } from "../feature-flags/feature-flag.service.js";
import { getInstalledVersion } from "../../lib/version.js";
import { ServiceUnavailableError } from "../../lib/errors.js";
import { requireChannelAccess } from "../../lib/permissions.js";

const mediaQuotaQuerySchema = z.object({ workspaceId: z.string().uuid().optional() });

export async function mediaRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.post("/media/uploads", async (request) => {
    const body = createMediaUploadSessionSchema.parse(request.body);
    const userId = requireUser(request).id;
    const workspaceId = body.channelId
      ? (await requireChannelAccess(userId, body.channelId)).workspaceId
      : undefined;
    const descriptor = clientDescriptorFromHeaders(request.headers);
    const flagContext = {
      userId,
      workspaceId,
      platform: descriptor.platform,
      channel: descriptor.channel,
      clientVersion: descriptor.clientVersion,
      capabilities: descriptor.capabilities,
      backendVersion: getInstalledVersion(),
    };
    if (body.chunked) {
      assertClientCapability(request.headers, CLIENT_CAPABILITIES.RESUMABLE_UPLOADS);
      if (!(await isFeatureEnabled("resumableUploads", flagContext))) {
        throw new ServiceUnavailableError(
          "Resumable uploads are temporarily unavailable; your local file has not been removed",
          "RESUMABLE_UPLOADS_DISABLED",
        );
      }
    }
    if (
      body.sizeBytes > MEDIA_LIMITS.MAX_CHUNK_SIZE_BYTES &&
      !(await isFeatureEnabled("largeUploads", flagContext))
    ) {
      throw new ServiceUnavailableError(
        "Large uploads are temporarily unavailable; smaller files still work",
        "LARGE_UPLOADS_DISABLED",
      );
    }
    await enforceDualRateLimit(
      rateLimitKey("media-session", userId),
      { limit: 20, windowSeconds: 60 },
      { limit: 100, windowSeconds: 3_600 },
      "MEDIA_UPLOAD_RATE_LIMITED",
    );
    await enforceDualRateLimit(
      rateLimitKey("media-upload-bytes", userId),
      { limit: 512, windowSeconds: 60 },
      { limit: 4_096, windowSeconds: 3_600 },
      "MEDIA_UPLOAD_VOLUME_RATE_LIMITED",
      Math.max(1, Math.ceil(body.sizeBytes / 1_048_576)),
    );
    return uploadService.createUploadSession(userId, body);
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
    assertClientCapability(request.headers, CLIENT_CAPABILITIES.RESUMABLE_UPLOADS);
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
    assertClientCapability(request.headers, CLIENT_CAPABILITIES.RESUMABLE_UPLOADS);
    await enforceRateLimit(rateLimitKey("media-complete", requireUser(request).id), 60, 60);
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
      include: { mediaAttachment: true, chunks: true },
    });
    if (!session) throw new NotFoundError("Upload session not found");
    return uploadService.toSessionDTO(session);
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

    await deliveryService.streamAttachmentVariant(
      userId,
      attachmentId,
      variant,
      reply,
      request.headers.range,
    );
    return reply;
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
    const { workspaceId } = mediaQuotaQuerySchema.parse(request.query);
    if (workspaceId) {
      const { requireWorkspaceMembership } = await import("../../lib/permissions.js");
      await requireWorkspaceMembership(requireUser(request).id, workspaceId);
    }
    return quotaService.getQuotaForUser(requireUser(request).id, workspaceId);
  });

  app.get("/media/metrics", async (request) => {
    const { workspaceId } = mediaQuotaQuerySchema.parse(request.query);
    if (workspaceId) {
      const { requireWorkspaceMembership } = await import("../../lib/permissions.js");
      await requireWorkspaceMembership(requireUser(request).id, workspaceId);
    }
    return quotaService.getStorageMetrics(requireUser(request).id, workspaceId);
  });

}
