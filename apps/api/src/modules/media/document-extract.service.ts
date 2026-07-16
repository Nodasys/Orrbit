import { prisma } from "../../lib/prisma.js";
import { getStorageAdapter } from "./storage/index.js";
import { extractAttachmentContent } from "./processors/text-extract.js";
import { enqueueMediaJob, completeJob, failJob, updateJobProgress } from "./job-queue.js";
import { emitMediaAttachmentUpdated } from "./media-emitter.js";
import { toMediaAttachmentDTO } from "./media-mapper.js";
import { env } from "../../config/env.js";

export async function enqueueDocumentEnrichment(attachmentId: string): Promise<void> {
  if (!env.DOCUMENT_SEARCH_ENABLED && !env.DOCUMENT_PREVIEWS_ENABLED) return;
  await prisma.mediaAttachment.update({
    where: { id: attachmentId },
    data: {
      textExtractStatus: "queued",
      searchIndexStatus: env.DOCUMENT_SEARCH_ENABLED ? "queued" : "unsupported",
      previewStatus: env.DOCUMENT_PREVIEWS_ENABLED ? "queued" : "unsupported",
      metadataStatus: "queued",
    },
  });
  await enqueueMediaJob({
    mediaAttachmentId: attachmentId,
    jobType: "extract_document_text",
  });
}

export async function runExtractDocumentTextJob(jobId: string): Promise<void> {
  const job = await prisma.mediaProcessingJob.findUnique({
    where: { id: jobId },
    include: { mediaAttachment: true },
  });
  if (!job) return;
  const attachment = job.mediaAttachment;

  try {
    await updateJobProgress(jobId, 10);
    await prisma.mediaAttachment.update({
      where: { id: attachment.id },
      data: { textExtractStatus: "extracting", metadataStatus: "extracting" },
    });

    const sourceBlobId = attachment.originalBlobId ?? attachment.primaryBlobId;
    if (!sourceBlobId) throw new Error("Missing source blob");
    const sourceBlob = await prisma.mediaBlob.findUniqueOrThrow({ where: { id: sourceBlobId } });
    if (Number(sourceBlob.sizeBytes) > env.DOCUMENT_MAX_SIZE) {
      await markUnsupported(attachment.id, "Document exceeds indexing size limit");
      await completeJob(jobId);
      await notify(attachment.id);
      return;
    }

    const storage = getStorageAdapter();
    const buffer = await storage.getObjectBuffer(sourceBlob.storageKey);
    const extracted = extractAttachmentContent({
      buffer,
      mimeType: attachment.detectedMimeType,
      extension: attachment.fileExtension,
      category: attachment.mediaCategory,
    });

    await updateJobProgress(jobId, 55);

    if (extracted.unsupported && extracted.segments.length === 0) {
      await prisma.mediaAttachment.update({
        where: { id: attachment.id },
        data: {
          metadataStatus: "ready",
          textExtractStatus: "unsupported",
          searchIndexStatus: "unsupported",
          previewStatus:
            attachment.mediaCategory === "image" || attachment.mediaCategory === "video"
              ? attachment.previewStatus
              : "unsupported",
          pageCount: extracted.pageCount ?? attachment.pageCount,
          sheetCount: extracted.sheetCount,
          slideCount: extracted.slideCount,
          archiveEntryCount: extracted.archiveEntryCount,
          archiveUncompressedBytes:
            extracted.archiveUncompressedBytes != null
              ? BigInt(extracted.archiveUncompressedBytes)
              : null,
          hasMacros: extracted.hasMacros || attachment.hasMacros,
          previewExcerpt: extracted.previewExcerpt || null,
        },
      });
      await completeJob(jobId);
      await notify(attachment.id);
      return;
    }

    const totalChars = extracted.segments.reduce((n, s) => n + s.content.length, 0);
    const extract = await prisma.documentExtract.upsert({
      where: { mediaAttachmentId: attachment.id },
      create: {
        mediaAttachmentId: attachment.id,
        checksumSha256: attachment.checksumSha256,
        status: "ready",
        extractor: extracted.extractor,
        language: extracted.language,
        totalChars,
        segmentCount: extracted.segments.length,
        version: 1,
      },
      update: {
        checksumSha256: attachment.checksumSha256,
        status: "ready",
        extractor: extracted.extractor,
        language: extracted.language,
        totalChars,
        segmentCount: extracted.segments.length,
        version: { increment: 1 },
        error: null,
      },
    });

    await prisma.documentTextSegment.deleteMany({ where: { documentExtractId: extract.id } });
    for (const segment of extracted.segments) {
      const row = await prisma.documentTextSegment.create({
        data: {
          documentExtractId: extract.id,
          kind: segment.kind,
          sequence: segment.sequence,
          label: segment.label,
          startRef: segment.startRef,
          endRef: segment.endRef,
          content: segment.content,
          contentChars: segment.content.length,
        },
      });
      await prisma.$executeRaw`
        UPDATE "DocumentTextSegment"
        SET search_vector = to_tsvector('simple', ${segment.content})
        WHERE id = ${row.id}::uuid
      `;
    }

    await prisma.mediaAttachment.update({
      where: { id: attachment.id },
      data: {
        metadataStatus: "ready",
        textExtractStatus: "ready",
        previewStatus: extracted.previewExcerpt ? "ready" : "partially_ready",
        searchIndexStatus: env.DOCUMENT_SEARCH_ENABLED ? "indexing" : "unsupported",
        pageCount: extracted.pageCount ?? attachment.pageCount,
        sheetCount: extracted.sheetCount,
        slideCount: extracted.slideCount,
        archiveEntryCount: extracted.archiveEntryCount,
        archiveUncompressedBytes:
          extracted.archiveUncompressedBytes != null
            ? BigInt(extracted.archiveUncompressedBytes)
            : null,
        hasMacros: extracted.hasMacros || attachment.hasMacros,
        detectedLanguage: extracted.language,
        detectedCodeLanguage: extracted.codeLanguage,
        previewExcerpt: extracted.previewExcerpt || null,
        extractedTextBytes: totalChars,
        searchDocumentVersion: { increment: 1 },
      },
    });

    await completeJob(jobId);
    await notify(attachment.id);

    if (env.DOCUMENT_SEARCH_ENABLED) {
      await enqueueMediaJob({
        mediaAttachmentId: attachment.id,
        jobType: "index_document_search",
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Extraction failed";
    await prisma.mediaAttachment.update({
      where: { id: attachment.id },
      data: {
        textExtractStatus: "failed",
        searchIndexStatus: "failed",
        metadataStatus: "failed",
        processingError: message.slice(0, 500),
      },
    });
    await failJob(jobId, message);
    await notify(attachment.id);
  }
}

export async function runIndexDocumentSearchJob(jobId: string): Promise<void> {
  const job = await prisma.mediaProcessingJob.findUnique({
    where: { id: jobId },
    include: { mediaAttachment: { include: { documentExtract: true } } },
  });
  if (!job) return;
  const attachment = job.mediaAttachment;

  try {
    await updateJobProgress(jobId, 20);
    const extract = attachment.documentExtract;
    if (!extract || extract.status !== "ready") {
      await prisma.mediaAttachment.update({
        where: { id: attachment.id },
        data: { searchIndexStatus: "unsupported" },
      });
      await completeJob(jobId);
      await notify(attachment.id);
      return;
    }

    // Filename + caption also searchable via attachment fields; segments already have tsvector.
    const filename = `${attachment.originalFilename} ${attachment.sanitizedFilename}`;
    await prisma.$executeRaw`
      UPDATE "DocumentTextSegment" AS s
      SET search_vector =
        setweight(to_tsvector('simple', ${filename}), 'A') ||
        coalesce(s.search_vector, ''::tsvector)
      WHERE s."documentExtractId" = ${extract.id}::uuid
        AND s.sequence = 0
    `;

    await prisma.documentExtract.update({
      where: { id: extract.id },
      data: { indexedAt: new Date(), status: "ready" },
    });
    await prisma.mediaAttachment.update({
      where: { id: attachment.id },
      data: {
        searchIndexStatus: "ready",
        lastIndexedAt: new Date(),
      },
    });
    await completeJob(jobId);
    await notify(attachment.id);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Indexing failed";
    await prisma.mediaAttachment.update({
      where: { id: attachment.id },
      data: { searchIndexStatus: "failed", processingError: message.slice(0, 500) },
    });
    await failJob(jobId, message);
    await notify(attachment.id);
  }
}

async function markUnsupported(attachmentId: string, reason: string): Promise<void> {
  await prisma.mediaAttachment.update({
    where: { id: attachmentId },
    data: {
      metadataStatus: "ready",
      textExtractStatus: "unsupported",
      searchIndexStatus: "unsupported",
      previewStatus: "unsupported",
      processingError: reason.slice(0, 500),
    },
  });
}

async function notify(attachmentId: string): Promise<void> {
  const row = await prisma.mediaAttachment.findUnique({
    where: { id: attachmentId },
    include: {
      messageLinks: { select: { dmMessageId: true, channelMessageId: true } },
    },
  });
  if (!row) return;
  emitMediaAttachmentUpdated(
    row.dmConversationId,
    toMediaAttachmentDTO(row),
    row.messageLinks.map((l) => l.dmMessageId).filter(Boolean) as string[],
    row.channelId,
  );
}
