import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { MultipartFile } from "@fastify/multipart";
import {
  MEDIA_INLINE_SAFE_MIME,
  MEDIA_LIMITS,
  type CreateMediaUploadSessionInput,
  type MediaUploadSessionDTO,
} from "@orrbit/shared";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { requireActiveDmMember } from "../dm/dm-access.js";
import { scanBufferForMalware } from "./antivirus.js";
import { newPublicId, sha256Hex, storeBlob } from "./blob.service.js";
import {
  categoryFromMimeOrExt,
  coerceVoiceCategory,
  detectMimeFromBuffer,
  extensionOf,
  isBlockedExtension,
  isMacroEnabledOffice,
  sanitizeFilename,
} from "./mime.js";
import { inspectArchive } from "./processors/document.js";
import { enqueueMediaJob } from "./job-queue.js";
import { jobTypeForCategory, runMediaJob } from "./process.service.js";
import { getMediaTempRoot } from "./storage/index.js";
import { toMediaAttachmentDTO } from "./media-mapper.js";
import { assertWithinUploadQuota } from "./quota.service.js";

async function readUploadBuffer(file: MultipartFile, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of file.file) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    size += buf.length;
    if (size > maxBytes) throw new BadRequestError("File exceeds size limit");
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function maxBytesForCategory(category: string): number {
  switch (category) {
    case "image":
      return Math.min(env.ATTACHMENTS_MAX_FILE_SIZE, MEDIA_LIMITS.DEFAULT_MAX_IMAGE_BYTES);
    case "video":
      return Math.min(env.ATTACHMENTS_MAX_FILE_SIZE, MEDIA_LIMITS.DEFAULT_MAX_VIDEO_BYTES);
    case "audio":
    case "voice":
      return Math.min(env.ATTACHMENTS_MAX_FILE_SIZE, MEDIA_LIMITS.DEFAULT_MAX_AUDIO_BYTES);
    default:
      return Math.min(env.ATTACHMENTS_MAX_FILE_SIZE, MEDIA_LIMITS.DEFAULT_MAX_DOCUMENT_BYTES);
  }
}

export async function createUploadSession(
  userId: string,
  input: CreateMediaUploadSessionInput,
): Promise<MediaUploadSessionDTO> {
  if (!env.ATTACHMENTS_ENABLED) throw new ForbiddenError("Attachments are disabled");

  if (input.dmConversationId) {
    await requireActiveDmMember(userId, input.dmConversationId);
  }
  if (input.channelId) {
    const { requireChannelAccess } = await import("../../lib/permissions.js");
    await requireChannelAccess(userId, input.channelId);
  }

  const existing = await prisma.mediaUploadSession.findUnique({
    where: {
      uploaderId_idempotencyKey: {
        uploaderId: userId,
        idempotencyKey: input.idempotencyKey,
      },
    },
    include: { mediaAttachment: true },
  });
  if (existing) {
    return toSessionDTO(existing);
  }

  if (input.sizeBytes > env.ATTACHMENTS_MAX_FILE_SIZE) {
    throw new BadRequestError("File exceeds size limit");
  }

  await assertWithinUploadQuota(userId, BigInt(input.sizeBytes));

  const ext = extensionOf(input.filename);
  if (isBlockedExtension(ext)) throw new BadRequestError("File type is not allowed");

  const chunkSize = input.chunked
    ? input.chunkSizeBytes ?? MEDIA_LIMITS.MAX_CHUNK_SIZE_BYTES
    : null;
  const totalChunks =
    input.chunked && chunkSize
      ? Math.ceil(input.sizeBytes / chunkSize)
      : null;

  const expiresAt = new Date(
    Date.now() + env.ATTACHMENTS_TEMP_RETENTION_HOURS * 3_600_000,
  );
  const publicId = newPublicId();
  const tempKey = input.chunked
    ? `attachments/temp/${userId}/${publicId}`
    : null;

  if (tempKey) {
    await mkdir(join(getMediaTempRoot(), publicId), { recursive: true });
  }

  const session = await prisma.mediaUploadSession.create({
    data: {
      publicId,
      uploaderId: userId,
      dmConversationId: input.dmConversationId ?? null,
      channelId: input.channelId ?? null,
      idempotencyKey: input.idempotencyKey,
      clientFilename: input.filename,
      clientMimeType: input.mimeType ?? null,
      sendAsDocument: input.sendAsDocument,
      spoiler: input.spoiler ?? false,
      isVoiceMessage: input.isVoiceMessage ?? false,
      expectedSizeBytes: BigInt(input.sizeBytes),
      chunkSizeBytes: chunkSize,
      totalChunks,
      tempStorageKey: tempKey,
      status: "uploading",
      expiresAt,
    },
    include: { mediaAttachment: true },
  });

  return toSessionDTO(session);
}

export async function uploadSimpleFile(
  userId: string,
  sessionId: string,
  file: MultipartFile,
): Promise<MediaUploadSessionDTO> {
  const session = await prisma.mediaUploadSession.findFirst({
    where: { id: sessionId, uploaderId: userId },
    include: { mediaAttachment: true },
  });
  if (!session) throw new NotFoundError("Upload session not found");
  if (session.status !== "uploading") throw new BadRequestError("Upload session is not open");
  if (session.expiresAt < new Date()) throw new BadRequestError("Upload session expired");
  if (session.mediaAttachmentId) return toSessionDTO(session);

  const buffer = await readUploadBuffer(file, Number(session.expectedSizeBytes));
  if (buffer.length !== Number(session.expectedSizeBytes) && buffer.length === 0) {
    throw new BadRequestError("Empty upload");
  }
  if (buffer.length > Number(session.expectedSizeBytes)) {
    throw new BadRequestError("Uploaded size exceeds declared size");
  }

  const attachment = await finalizeUploadedBuffer(userId, session, buffer);
  const refreshed = await prisma.mediaUploadSession.findUniqueOrThrow({
    where: { id: session.id },
    include: { mediaAttachment: true },
  });
  void attachment;
  return toSessionDTO(refreshed);
}

export async function uploadChunk(
  userId: string,
  sessionId: string,
  chunkIndex: number,
  file: MultipartFile,
): Promise<MediaUploadSessionDTO> {
  const session = await prisma.mediaUploadSession.findFirst({
    where: { id: sessionId, uploaderId: userId },
  });
  if (!session) throw new NotFoundError("Upload session not found");
  if (!session.chunkSizeBytes || !session.totalChunks) {
    throw new BadRequestError("Session is not chunked");
  }
  if (chunkIndex < 0 || chunkIndex >= session.totalChunks) {
    throw new BadRequestError("Invalid chunk index");
  }

  const received = Array.isArray(session.receivedChunkIndexes)
    ? (session.receivedChunkIndexes as number[])
    : [];
  if (received.includes(chunkIndex)) {
    return toSessionDTO(
      await prisma.mediaUploadSession.findUniqueOrThrow({
        where: { id: session.id },
        include: { mediaAttachment: true },
      }),
    );
  }

  const maxChunk = session.chunkSizeBytes;
  const buffer = await readUploadBuffer(file, maxChunk);
  const dir = join(getMediaTempRoot(), session.publicId);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `chunk-${chunkIndex}`), buffer);

  const next = [...received, chunkIndex].sort((a, b) => a - b);
  const updated = await prisma.mediaUploadSession.update({
    where: { id: session.id },
    data: {
      receivedChunkIndexes: next,
      receivedSizeBytes: BigInt(Number(session.receivedSizeBytes) + buffer.length),
    },
    include: { mediaAttachment: true },
  });
  return toSessionDTO(updated);
}

export async function completeChunkedUpload(
  userId: string,
  sessionId: string,
  checksumSha256?: string,
): Promise<MediaUploadSessionDTO> {
  const session = await prisma.mediaUploadSession.findFirst({
    where: { id: sessionId, uploaderId: userId },
    include: { mediaAttachment: true },
  });
  if (!session) throw new NotFoundError("Upload session not found");
  if (session.mediaAttachmentId) return toSessionDTO(session);
  if (!session.totalChunks || !session.chunkSizeBytes) {
    throw new BadRequestError("Session is not chunked");
  }

  const received = Array.isArray(session.receivedChunkIndexes)
    ? (session.receivedChunkIndexes as number[])
    : [];
  if (received.length !== session.totalChunks) {
    throw new BadRequestError("Missing chunks");
  }

  const dir = join(getMediaTempRoot(), session.publicId);
  const parts: Buffer[] = [];
  for (let i = 0; i < session.totalChunks; i++) {
    parts.push(await readFile(join(dir, `chunk-${i}`)));
  }
  const buffer = Buffer.concat(parts);
  if (checksumSha256 && sha256Hex(buffer).toLowerCase() !== checksumSha256.toLowerCase()) {
    throw new BadRequestError("Checksum mismatch");
  }

  await finalizeUploadedBuffer(userId, session, buffer);
  await rm(dir, { recursive: true, force: true });

  return toSessionDTO(
    await prisma.mediaUploadSession.findUniqueOrThrow({
      where: { id: session.id },
      include: { mediaAttachment: true },
    }),
  );
}

export async function cancelUploadSession(userId: string, sessionId: string): Promise<void> {
  const session = await prisma.mediaUploadSession.findFirst({
    where: { id: sessionId, uploaderId: userId },
  });
  if (!session) throw new NotFoundError("Upload session not found");
  await prisma.mediaUploadSession.update({
    where: { id: session.id },
    data: { status: "cancelled" },
  });
  if (session.publicId) {
    await rm(join(getMediaTempRoot(), session.publicId), { recursive: true, force: true }).catch(
      () => undefined,
    );
  }
}

async function finalizeUploadedBuffer(
  userId: string,
  session: {
    id: string;
    dmConversationId: string | null;
    channelId: string | null;
    clientFilename: string;
    clientMimeType: string | null;
    sendAsDocument: boolean;
    spoiler?: boolean;
    isVoiceMessage?: boolean;
    expectedSizeBytes: bigint;
  },
  buffer: Buffer,
) {
  const sanitized = sanitizeFilename(session.clientFilename);
  const clientExt = extensionOf(sanitized);
  const detected = await detectMimeFromBuffer(buffer, clientExt);

  if (isBlockedExtension(detected.ext) || isBlockedExtension(clientExt)) {
    throw new BadRequestError("File type is not allowed");
  }

  // Reject executable masquerading: PE/ELF magic.
  if (
    (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) ||
    (buffer.length >= 4 &&
      buffer[0] === 0x7f &&
      buffer[1] === 0x45 &&
      buffer[2] === 0x4c &&
      buffer[3] === 0x46)
  ) {
    throw new BadRequestError("Executable files are not allowed");
  }

  await scanBufferForMalware(buffer);
  if (detected.mime === "application/zip" || detected.ext === "zip") {
    inspectArchive(buffer);
  }

  let category = coerceVoiceCategory(categoryFromMimeOrExt(detected.mime, detected.ext), {
    isVoiceMessage: session.isVoiceMessage,
    filename: sanitized,
    clientMimeType: session.clientMimeType,
    detectedMime: detected.mime,
    detectedExt: detected.ext,
  });

  const maxBytes = maxBytesForCategory(category);
  if (buffer.length > maxBytes) throw new BadRequestError("File exceeds category size limit");

  const checksum = sha256Hex(buffer);
  const blob = await storeBlob({
    buffer,
    mimeType: detected.mime,
    category:
      category === "image"
        ? "images"
        : category === "video"
          ? "videos"
          : category === "audio" || category === "voice"
            ? "audio"
            : "documents",
    ext: detected.ext,
    userId,
  });

  const needsProcessing =
    !session.sendAsDocument &&
    (category === "image" || category === "video" || category === "audio" || category === "voice");

  // Instant Discord-style UX: browser-playable originals are displayable immediately.
  // Optimization still runs in the background and swaps variants when done.
  const availableImmediately =
    !needsProcessing ||
    category === "image" ||
    MEDIA_INLINE_SAFE_MIME.has(detected.mime);

  const attachment = await prisma.mediaAttachment.create({
    data: {
      publicId: newPublicId(),
      uploaderId: userId,
      dmConversationId: session.dmConversationId,
      channelId: session.channelId,
      originalFilename: session.clientFilename,
      sanitizedFilename: sanitized,
      clientMimeType: session.clientMimeType,
      detectedMimeType: detected.mime,
      mediaCategory: category,
      fileExtension: detected.ext,
      primaryBlobId: blob.id,
      originalBlobId: blob.id,
      originalSizeBytes: BigInt(buffer.length),
      optimizedSizeBytes: session.sendAsDocument ? BigInt(buffer.length) : null,
      checksumSha256: checksum,
      status: availableImmediately ? "ready" : "queued",
      progress: availableImmediately ? 100 : 0,
      sendAsDocument: session.sendAsDocument,
      hasMacros: isMacroEnabledOffice(detected.ext),
      referenceCount: 0,
    },
  });

  await prisma.mediaUploadSession.update({
    where: { id: session.id },
    data: {
      status: availableImmediately ? "ready" : "queued",
      receivedSizeBytes: BigInt(buffer.length),
      mediaAttachmentId: attachment.id,
    },
  });

  if (needsProcessing) {
    const jobId = await enqueueMediaJob({
      mediaAttachmentId: attachment.id,
      jobType: jobTypeForCategory(category),
    });
    if (env.MEDIA_INLINE_PROCESSING && category === "image") {
      // Process images inline for snappy DM UX; video/audio stay on the worker.
      void runMediaJob(jobId);
    }
  } else if (
    category === "document" ||
    category === "archive" ||
    category === "other" ||
    session.sendAsDocument
  ) {
    // Documents are ready for download immediately; enrich/search asynchronously.
    const { enqueueDocumentEnrichment } = await import("./document-extract.service.js");
    void enqueueDocumentEnrichment(attachment.id);
  }

  return attachment;
}

function toSessionDTO(session: {
  id: string;
  publicId: string;
  status: string;
  expectedSizeBytes: bigint;
  receivedSizeBytes: bigint;
  chunkSizeBytes: number | null;
  totalChunks: number | null;
  receivedChunkIndexes: unknown;
  expiresAt: Date;
  mediaAttachment: Parameters<typeof toMediaAttachmentDTO>[0] | null;
}): MediaUploadSessionDTO {
  return {
    id: session.id,
    publicId: session.publicId,
    status: session.status as MediaUploadSessionDTO["status"],
    expectedSizeBytes: Number(session.expectedSizeBytes),
    receivedSizeBytes: Number(session.receivedSizeBytes),
    chunkSizeBytes: session.chunkSizeBytes,
    totalChunks: session.totalChunks,
    receivedChunkIndexes: Array.isArray(session.receivedChunkIndexes)
      ? (session.receivedChunkIndexes as number[])
      : [],
    expiresAt: session.expiresAt.toISOString(),
    attachment: session.mediaAttachment ? toMediaAttachmentDTO(session.mediaAttachment) : null,
  };
}
