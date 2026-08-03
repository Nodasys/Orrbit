import type { MediaCategory, MediaJobType } from "@prisma/client";
import { env } from "../../config/env.js";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { getInstalledVersion } from "../../lib/version.js";
import { isFeatureEnabled } from "../feature-flags/feature-flag.service.js";
import { releaseBlob, storeBlob } from "./blob.service.js";
import { completeJob, deferJob, failJob, updateJobProgress } from "./job-queue.js";
import { emitMediaAttachmentUpdated } from "./media-emitter.js";
import { toMediaAttachmentDTO } from "./media-mapper.js";
import { processAudioBuffer } from "./processors/audio.js";
import { inspectPdf } from "./processors/document.js";
import { processImageBuffer, rasterizeSvg } from "./processors/image.js";
import { processVideoBuffer } from "./processors/video.js";
import { getStorageAdapter } from "./storage/index.js";

function categoryStorage(category: MediaCategory): "images" | "videos" | "audio" | "documents" {
  if (category === "image") return "images";
  if (category === "video") return "videos";
  if (category === "audio" || category === "voice") return "audio";
  return "documents";
}

function jobTypeForCategory(category: MediaCategory): MediaJobType {
  if (category === "image") return "process_image";
  if (category === "video") return "process_video";
  if (category === "audio" || category === "voice") return "process_audio";
  return "process_document";
}

export { jobTypeForCategory };

export async function runMediaJob(jobId: string): Promise<void> {
  const job = await prisma.mediaProcessingJob.findUnique({
    where: { id: jobId },
    include: { mediaAttachment: true },
  });
  if (!job) return;

  const attachment = job.mediaAttachment;
  if (
    !(await isFeatureEnabled("mediaProcessing", {
      userId: attachment.uploaderId,
      workspaceId: attachment.workspaceId,
      backendVersion: getInstalledVersion(),
    }))
  ) {
    await deferJob(jobId, "Media processing paused by operator kill switch");
    return;
  }
  try {
    await updateJobProgress(jobId, 5);
    const storage = getStorageAdapter();

    // Load source from original blob or primary temp blob.
    const sourceBlobId = attachment.originalBlobId ?? attachment.primaryBlobId;
    if (!sourceBlobId) throw new Error("Missing source blob");
    const sourceBlob = await prisma.mediaBlob.findUniqueOrThrow({ where: { id: sourceBlobId } });
    let source = await storage.getObjectBuffer(sourceBlob.storageKey);

    if (job.jobType === "extract_document_text") {
      const { runExtractDocumentTextJob } = await import("./document-extract.service.js");
      await runExtractDocumentTextJob(jobId);
      return;
    }
    if (job.jobType === "index_document_search") {
      const { runIndexDocumentSearchJob } = await import("./document-extract.service.js");
      await runIndexDocumentSearchJob(jobId);
      return;
    }

    if (attachment.sendAsDocument || job.jobType === "process_document") {
      let pageCount: number | null = null;
      if (attachment.detectedMimeType === "application/pdf") {
        pageCount = inspectPdf(source).pageCount;
      }
      await prisma.mediaAttachment.update({
        where: { id: attachment.id },
        data: {
          status: "ready",
          progress: 100,
          pageCount,
          optimizedSizeBytes: attachment.originalSizeBytes,
          compressionRatio: 1,
          processingError: null,
          metadataStatus: "ready",
        },
      });
      await completeJob(jobId);
      await notifyAttachment(attachment.id);
      const { enqueueDocumentEnrichment } = await import("./document-extract.service.js");
      await enqueueDocumentEnrichment(attachment.id);
      return;
    }

    if (job.jobType === "process_image" || attachment.mediaCategory === "image") {
      if (attachment.detectedMimeType === "image/svg+xml") {
        source = await rasterizeSvg(source);
      }
      await updateJobProgress(jobId, 20);
      const processed = await processImageBuffer(source);
      await updateJobProgress(jobId, 70);

      const primary = await storeBlob({
        buffer: processed.primary.buffer,
        mimeType: processed.primary.mimeType,
        category: "images",
        ext: processed.primary.ext,
        userId: attachment.uploaderId,
      });
      const thumbnail = await storeBlob({
        buffer: processed.thumbnail.buffer,
        mimeType: processed.thumbnail.mimeType,
        category: "thumbnails",
        ext: processed.thumbnail.ext,
        userId: attachment.uploaderId,
      });
      const preview = await storeBlob({
        buffer: processed.preview.buffer,
        mimeType: processed.preview.mimeType,
        category: "previews",
        ext: processed.preview.ext,
        userId: attachment.uploaderId,
      });
      let fullscreenId: string | null = null;
      if (processed.fullscreen) {
        fullscreenId = (
          await storeBlob({
            buffer: processed.fullscreen.buffer,
            mimeType: processed.fullscreen.mimeType,
            category: "images",
            ext: processed.fullscreen.ext,
            userId: attachment.uploaderId,
          })
        ).id;
      }

      const oldPrimary = attachment.primaryBlobId;
      const keepOriginal = env.IMAGE_ORIGINAL_RETENTION || attachment.sendAsDocument;

      await prisma.mediaAttachment.update({
        where: { id: attachment.id },
        data: {
          primaryBlobId: primary.id,
          thumbnailBlobId: thumbnail.id,
          previewBlobId: preview.id,
          fullscreenBlobId: fullscreenId,
          originalBlobId: keepOriginal ? (attachment.originalBlobId ?? sourceBlobId) : null,
          detectedMimeType: processed.primary.mimeType,
          fileExtension: processed.primary.ext,
          optimizedSizeBytes: primary.sizeBytes,
          compressionRatio:
            Number(attachment.originalSizeBytes) > 0
              ? Number(primary.sizeBytes) / Number(attachment.originalSizeBytes)
              : null,
          width: processed.originalWidth,
          height: processed.originalHeight,
          perceptualHash: processed.perceptualHash,
          status: "ready",
          progress: 100,
          processingError: null,
        },
      });

      if (!keepOriginal && oldPrimary && oldPrimary !== primary.id) {
        await releaseBlob(oldPrimary);
      }
      if (!keepOriginal && sourceBlobId !== primary.id && sourceBlobId !== oldPrimary) {
        await releaseBlob(sourceBlobId);
      }

      await completeJob(jobId);
      await notifyAttachment(attachment.id);
      // Optional OCR path is capability-gated and not auto-queued here.
      return;
    }

    if (job.jobType === "process_video" || attachment.mediaCategory === "video") {
      const processed = await processVideoBuffer(source, (p) => {
        void updateJobProgress(jobId, 10 + p * 0.8);
      });
      const primary = await storeBlob({
        buffer: processed.primary,
        mimeType: processed.primaryMime,
        category: "videos",
        ext: processed.primaryExt,
        userId: attachment.uploaderId,
      });
      const poster = await storeBlob({
        buffer: processed.poster,
        mimeType: "image/jpeg",
        category: "thumbnails",
        ext: "jpg",
        userId: attachment.uploaderId,
      });
      const oldPrimary = attachment.primaryBlobId;
      await prisma.mediaAttachment.update({
        where: { id: attachment.id },
        data: {
          primaryBlobId: primary.id,
          posterBlobId: poster.id,
          thumbnailBlobId: poster.id,
          previewBlobId: poster.id,
          originalBlobId: env.IMAGE_ORIGINAL_RETENTION ? sourceBlobId : null,
          detectedMimeType: processed.primaryMime,
          fileExtension: processed.primaryExt,
          optimizedSizeBytes: primary.sizeBytes,
          compressionRatio:
            Number(attachment.originalSizeBytes) > 0
              ? Number(primary.sizeBytes) / Number(attachment.originalSizeBytes)
              : null,
          width: processed.width,
          height: processed.height,
          durationMs: processed.durationMs,
          frameRate: processed.frameRate,
          videoCodec: processed.videoCodec,
          audioCodec: processed.audioCodec,
          status: "ready",
          progress: 100,
          processingError: null,
        },
      });
      if (!env.IMAGE_ORIGINAL_RETENTION && oldPrimary && oldPrimary !== primary.id) {
        await releaseBlob(oldPrimary);
      }
      await completeJob(jobId);
      await notifyAttachment(attachment.id);
      return;
    }

    if (
      job.jobType === "process_audio" ||
      attachment.mediaCategory === "audio" ||
      attachment.mediaCategory === "voice"
    ) {
      const processed = await processAudioBuffer(source, {
        voice: attachment.mediaCategory === "voice",
      });
      const primary = await storeBlob({
        buffer: processed.primary,
        mimeType: processed.primaryMime,
        category: "audio",
        ext: processed.primaryExt,
        userId: attachment.uploaderId,
      });
      const oldPrimary = attachment.primaryBlobId;
      await prisma.mediaAttachment.update({
        where: { id: attachment.id },
        data: {
          primaryBlobId: primary.id,
          originalBlobId: null,
          detectedMimeType: processed.primaryMime,
          fileExtension: processed.primaryExt,
          optimizedSizeBytes: primary.sizeBytes,
          compressionRatio:
            Number(attachment.originalSizeBytes) > 0
              ? Number(primary.sizeBytes) / Number(attachment.originalSizeBytes)
              : null,
          durationMs: processed.durationMs,
          audioCodec: processed.audioCodec,
          audioBitrate: processed.audioBitrate,
          waveformJson: processed.waveform,
          status: "ready",
          progress: 100,
          processingError: null,
        },
      });
      if (oldPrimary && oldPrimary !== primary.id) await releaseBlob(oldPrimary);
      await completeJob(jobId);
      await notifyAttachment(attachment.id);
      return;
    }

    // Fallback: mark ready as stored document
    await prisma.mediaAttachment.update({
      where: { id: attachment.id },
      data: {
        status: "ready",
        progress: 100,
        optimizedSizeBytes: attachment.originalSizeBytes,
        compressionRatio: 1,
        metadataStatus: "ready",
      },
    });
    await completeJob(jobId);
    await notifyAttachment(attachment.id);
    const { enqueueDocumentEnrichment } = await import("./document-extract.service.js");
    await enqueueDocumentEnrichment(attachment.id);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Processing failed";
    await failJob(jobId, message, {
      retryable: !(err instanceof BadRequestError || err instanceof NotFoundError),
    });
    await notifyAttachment(attachment.id);
  }
}

async function notifyAttachment(attachmentId: string): Promise<void> {
  const row = await prisma.mediaAttachment.findUnique({
    where: { id: attachmentId },
    include: {
      messageLinks: { select: { dmMessageId: true, sortOrder: true, caption: true } },
    },
  });
  if (!row) return;
  const dto = toMediaAttachmentDTO(row);
  emitMediaAttachmentUpdated(
    row.dmConversationId,
    dto,
    row.messageLinks.map((l) => l.dmMessageId).filter(Boolean) as string[],
    row.channelId,
  );
}

export async function retryAttachmentProcessing(
  attachmentId: string,
  userId: string,
): Promise<void> {
  const attachment = await prisma.mediaAttachment.findFirst({
    where: {
      id: attachmentId,
      uploaderId: userId,
      deletedAt: null,
      retentionState: "active",
      scanStatus: { in: ["clean", "unavailable"] },
      status: "failed",
    },
  });
  if (!attachment) return;
  await prisma.mediaAttachment.update({
    where: { id: attachmentId },
    data: { status: "queued", progress: 0, processingError: null },
  });
  const { enqueueMediaJob } = await import("./job-queue.js");
  await enqueueMediaJob({
    mediaAttachmentId: attachmentId,
    jobType: jobTypeForCategory(attachment.mediaCategory),
  });
}

void categoryStorage;
