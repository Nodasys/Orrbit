import type { MultipartFile } from "@fastify/multipart";
import { Prisma, type MediaUploadSession } from "@prisma/client";
import {
  MEDIA_INLINE_SAFE_MIME,
  MEDIA_LIMITS,
  type CreateMediaUploadSessionInput,
  type MediaUploadSessionDTO,
} from "@orrbit/shared";
import { env } from "../../config/env.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { increment } from "../../lib/metrics.js";
import { requireChannelAccess } from "../../lib/permissions.js";
import { requireActiveDmMember } from "../dm/dm-access.js";
import { scanBufferForMalware, shouldQuarantineScan } from "./antivirus.js";
import { newPublicId, releaseBlob, sha256Hex, storeBlob } from "./blob.service.js";
import { enqueueMediaJob } from "./job-queue.js";
import { toMediaAttachmentDTO } from "./media-mapper.js";
import {
  categoryFromMimeOrExt,
  coerceVoiceCategory,
  detectMimeFromBuffer,
  extensionOf,
  isBlockedExtension,
  isMacroEnabledOffice,
  mimeTypesConsistent,
  sanitizeFilename,
} from "./mime.js";
import { jobTypeForCategory, runMediaJob } from "./process.service.js";
import { inspectArchive } from "./processors/document.js";
import {
  finalizeUploadQuota,
  releaseUploadReservation,
  reserveUploadQuota,
} from "./quota.service.js";
import { getStorageAdapter } from "./storage/index.js";

type SessionWithRelations = Prisma.MediaUploadSessionGetPayload<{
  include: { mediaAttachment: true; chunks: true };
}>;

const sessionInclude = { mediaAttachment: true, chunks: true } as const;

async function readUploadBuffer(file: MultipartFile, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of file.file) {
    const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    size += buffer.length;
    if (size > maxBytes) throw new BadRequestError("File exceeds size limit");
    chunks.push(buffer);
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

function assertSessionOpen(session: MediaUploadSession): void {
  if (session.status !== "uploading") throw new BadRequestError("Upload session is not open");
  if (session.expiresAt <= new Date()) throw new BadRequestError("Upload session expired");
}

function assertIdempotencyMatches(
  session: MediaUploadSession,
  input: CreateMediaUploadSessionInput,
): void {
  if (
    session.clientFilename !== input.filename ||
    session.expectedSizeBytes !== BigInt(input.sizeBytes) ||
    session.dmConversationId !== (input.dmConversationId ?? null) ||
    session.channelId !== (input.channelId ?? null) ||
    Boolean(session.chunkSizeBytes) !== Boolean(input.chunked)
  ) {
    throw new ConflictError("Idempotency key was already used for a different upload");
  }
}

async function getOwnedSession(userId: string, sessionId: string): Promise<SessionWithRelations> {
  let session = await prisma.mediaUploadSession.findFirst({
    where: { id: sessionId, uploaderId: userId },
    include: sessionInclude,
  });
  if (!session) throw new NotFoundError("Upload session not found");
  if (
    session.status === "processing" &&
    !session.mediaAttachmentId &&
    session.updatedAt < new Date(Date.now() - 15 * 60_000)
  ) {
    await prisma.mediaUploadSession.updateMany({
      where: { id: session.id, status: "processing", mediaAttachmentId: null },
      data: { status: "uploading" },
    });
    session = await prisma.mediaUploadSession.findUniqueOrThrow({
      where: { id: session.id },
      include: sessionInclude,
    });
  }
  return session;
}

export async function createUploadSession(
  userId: string,
  input: CreateMediaUploadSessionInput,
): Promise<MediaUploadSessionDTO> {
  if (!env.ATTACHMENTS_ENABLED) throw new ForbiddenError("Attachments are disabled");
  if (input.sizeBytes > env.ATTACHMENTS_MAX_FILE_SIZE) {
    throw new BadRequestError("File exceeds size limit");
  }

  let workspaceId: string | null = null;
  if (input.dmConversationId) await requireActiveDmMember(userId, input.dmConversationId);
  if (input.channelId) {
    workspaceId = (await requireChannelAccess(userId, input.channelId)).workspaceId;
  }

  const ext = extensionOf(input.filename);
  if (isBlockedExtension(ext)) throw new BadRequestError("File type is not allowed");

  const existing = await prisma.mediaUploadSession.findUnique({
    where: {
      uploaderId_idempotencyKey: { uploaderId: userId, idempotencyKey: input.idempotencyKey },
    },
    include: sessionInclude,
  });
  if (existing) {
    assertIdempotencyMatches(existing, input);
    return toSessionDTO(existing);
  }

  const chunkSize = input.chunked
    ? input.chunkSizeBytes ?? MEDIA_LIMITS.MAX_CHUNK_SIZE_BYTES
    : null;
  const totalChunks = chunkSize ? Math.ceil(input.sizeBytes / chunkSize) : null;
  const expiresAt = new Date(Date.now() + env.ATTACHMENTS_TEMP_RETENTION_HOURS * 3_600_000);
  const publicId = newPublicId();
  const reservedSizeBytes = BigInt(input.sizeBytes);

  try {
    const session = await prisma.$transaction(async (tx) => {
      await reserveUploadQuota(tx, userId, workspaceId, reservedSizeBytes);
      return tx.mediaUploadSession.create({
        data: {
          publicId,
          uploaderId: userId,
          workspaceId,
          dmConversationId: input.dmConversationId ?? null,
          channelId: input.channelId ?? null,
          idempotencyKey: input.idempotencyKey,
          clientFilename: input.filename,
          clientMimeType: input.mimeType ?? null,
          sendAsDocument: input.sendAsDocument ?? false,
          spoiler: input.spoiler ?? false,
          isVoiceMessage: input.isVoiceMessage ?? false,
          expectedSizeBytes: reservedSizeBytes,
          reservedSizeBytes,
          chunkSizeBytes: chunkSize,
          totalChunks,
          tempStorageKey: chunkSize ? `attachments/temp/${publicId}` : null,
          status: "uploading",
          expiresAt,
        },
        include: sessionInclude,
      });
    });
    increment("orrbit_media_upload_sessions_total");
    return toSessionDTO(session);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const raced = await prisma.mediaUploadSession.findUnique({
        where: {
          uploaderId_idempotencyKey: { uploaderId: userId, idempotencyKey: input.idempotencyKey },
        },
        include: sessionInclude,
      });
      if (raced) {
        assertIdempotencyMatches(raced, input);
        return toSessionDTO(raced);
      }
    }
    throw error;
  }
}

export async function uploadSimpleFile(
  userId: string,
  sessionId: string,
  file: MultipartFile,
): Promise<MediaUploadSessionDTO> {
  const session = await getOwnedSession(userId, sessionId);
  if (session.mediaAttachmentId) return toSessionDTO(session);
  if (session.chunkSizeBytes) throw new BadRequestError("Session requires chunked upload");
  assertSessionOpen(session);

  const expected = Number(session.expectedSizeBytes);
  const buffer = await readUploadBuffer(file, expected);
  if (buffer.length !== expected) throw new BadRequestError("Uploaded size does not match declared size");

  await claimAndFinalize(session, buffer);
  return toSessionDTO(await getOwnedSession(userId, sessionId));
}

export async function uploadChunk(
  userId: string,
  sessionId: string,
  chunkIndex: number,
  file: MultipartFile,
): Promise<MediaUploadSessionDTO> {
  const session = await getOwnedSession(userId, sessionId);
  assertSessionOpen(session);
  if (!session.chunkSizeBytes || !session.totalChunks) {
    throw new BadRequestError("Session is not chunked");
  }
  if (chunkIndex < 0 || chunkIndex >= session.totalChunks) {
    throw new BadRequestError("Invalid chunk index");
  }

  const expectedChunkBytes = Math.min(
    session.chunkSizeBytes,
    Number(session.expectedSizeBytes) - chunkIndex * session.chunkSizeBytes,
  );
  const buffer = await readUploadBuffer(file, expectedChunkBytes);
  if (buffer.length !== expectedChunkBytes) {
    throw new BadRequestError("Chunk size does not match the upload session");
  }

  const checksum = sha256Hex(buffer);
  increment("orrbit_media_upload_chunk_bytes_total", undefined, buffer.length);
  const existing = session.chunks.find((chunk) => chunk.chunkIndex === chunkIndex);
  if (existing) {
    if (existing.checksumSha256 !== checksum || existing.sizeBytes !== buffer.length) {
      throw new BadRequestError("Chunk index was already uploaded with different content");
    }
    return toSessionDTO(session);
  }

  const storage = getStorageAdapter();
  const storageKey = `attachments/temp/${session.publicId}/chunk-${chunkIndex}-${checksum}`;
  await storage.putObject({
    key: storageKey,
    body: buffer,
    contentType: "application/octet-stream",
    contentLength: buffer.length,
  });

  try {
    await prisma.$transaction(async (tx) => {
      await tx.mediaUploadChunk.create({
        data: {
          uploadSessionId: session.id,
          chunkIndex,
          sizeBytes: buffer.length,
          checksumSha256: checksum,
          storageKey,
        },
      });
      await tx.mediaUploadSession.update({
        where: { id: session.id },
        data: { receivedSizeBytes: { increment: BigInt(buffer.length) } },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const raced = await prisma.mediaUploadChunk.findUnique({
        where: { uploadSessionId_chunkIndex: { uploadSessionId: session.id, chunkIndex } },
      });
      if (raced?.checksumSha256 === checksum && raced.sizeBytes === buffer.length) {
        return toSessionDTO(await getOwnedSession(userId, sessionId));
      }
      await storage.deleteObject(storageKey).catch(() => undefined);
      throw new BadRequestError("Chunk index was already uploaded with different content");
    }
    await storage.deleteObject(storageKey).catch(() => undefined);
    throw error;
  }

  return toSessionDTO(await getOwnedSession(userId, sessionId));
}

export async function completeChunkedUpload(
  userId: string,
  sessionId: string,
  checksumSha256?: string,
): Promise<MediaUploadSessionDTO> {
  const session = await getOwnedSession(userId, sessionId);
  if (session.mediaAttachmentId) return toSessionDTO(session);
  assertSessionOpen(session);
  if (!session.totalChunks || !session.chunkSizeBytes) {
    throw new BadRequestError("Session is not chunked");
  }
  if (session.chunks.length !== session.totalChunks) throw new BadRequestError("Missing chunks");

  const ordered = [...session.chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  if (ordered.some((chunk, index) => chunk.chunkIndex !== index)) {
    throw new BadRequestError("Missing chunks");
  }

  const storage = getStorageAdapter();
  const parts: Buffer[] = [];
  for (const chunk of ordered) parts.push(await storage.getObjectBuffer(chunk.storageKey));
  const buffer = Buffer.concat(parts);
  if (buffer.length !== Number(session.expectedSizeBytes)) {
    throw new BadRequestError("Uploaded size does not match declared size");
  }
  if (checksumSha256 && sha256Hex(buffer).toLowerCase() !== checksumSha256.toLowerCase()) {
    throw new BadRequestError("Checksum mismatch");
  }

  const finalized = await claimAndFinalize(session, buffer);
  if (finalized) {
    await Promise.all(ordered.map((chunk) => storage.deleteObject(chunk.storageKey)));
    await prisma.mediaUploadChunk.deleteMany({ where: { uploadSessionId: session.id } });
  }
  return toSessionDTO(await getOwnedSession(userId, sessionId));
}

export async function cancelUploadSession(userId: string, sessionId: string): Promise<void> {
  const session = await getOwnedSession(userId, sessionId);
  if (session.mediaAttachmentId || session.status === "cancelled") return;
  const claimed = await prisma.mediaUploadSession.updateMany({
    where: { id: session.id, status: "uploading" },
    data: { status: "cancelled", cancelledAt: new Date(), reservedSizeBytes: 0n },
  });
  if (claimed.count === 0) throw new BadRequestError("Upload session cannot be cancelled");

  await releaseUploadReservation(session);
  const storage = getStorageAdapter();
  await Promise.all(session.chunks.map((chunk) => storage.deleteObject(chunk.storageKey)));
  await prisma.mediaUploadChunk.deleteMany({ where: { uploadSessionId: session.id } });
}

async function claimAndFinalize(
  session: SessionWithRelations,
  buffer: Buffer,
): Promise<boolean> {
  const claimed = await prisma.mediaUploadSession.updateMany({
    where: { id: session.id, status: "uploading", mediaAttachmentId: null },
    data: { status: "processing" },
  });
  if (claimed.count === 0) {
    const current = await prisma.mediaUploadSession.findUnique({ where: { id: session.id } });
    if (current?.mediaAttachmentId || current?.status === "processing") return false;
    throw new BadRequestError("Upload is already being finalized");
  }

  try {
    await finalizeUploadedBuffer(session, buffer);
  } catch (error) {
    await prisma.mediaUploadSession.updateMany({
      where: { id: session.id, status: "processing", mediaAttachmentId: null },
      data: { status: "uploading" },
    });
    throw error;
  }
  return true;
}

async function finalizeUploadedBuffer(session: SessionWithRelations, buffer: Buffer): Promise<void> {
  const sanitized = sanitizeFilename(session.clientFilename);
  const clientExt = extensionOf(sanitized);
  const detected = await detectMimeFromBuffer(buffer, clientExt);

  if (isBlockedExtension(detected.ext) || isBlockedExtension(clientExt)) {
    throw new BadRequestError("File type is not allowed");
  }
  if (!mimeTypesConsistent(session.clientMimeType, detected.mime, session.isVoiceMessage)) {
    throw new BadRequestError("Declared MIME type does not match file contents");
  }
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

  const category = coerceVoiceCategory(
    categoryFromMimeOrExt(detected.mime, detected.ext),
    {
      isVoiceMessage: session.isVoiceMessage,
      filename: sanitized,
      clientMimeType: session.clientMimeType,
      detectedMime: detected.mime,
      detectedExt: detected.ext,
    },
  );
  if (buffer.length > maxBytesForCategory(category)) {
    throw new BadRequestError("File exceeds category size limit");
  }
  if (detected.mime === "application/zip" || detected.ext === "zip") inspectArchive(buffer);

  const scan = await scanBufferForMalware(buffer);
  const riskyWithoutScan =
    ["document", "archive", "other"].includes(category) ||
    detected.mime === "image/svg+xml" ||
    isMacroEnabledOffice(clientExt);
  const quarantined = shouldQuarantineScan(scan, riskyWithoutScan);
  const checksum = sha256Hex(buffer);
  const blob = await storeBlob({
    buffer,
    mimeType: detected.mime,
    category: quarantined
      ? "quarantine"
      : category === "image"
        ? "images"
        : category === "video"
          ? "videos"
          : category === "audio" || category === "voice"
            ? "audio"
            : "documents",
    ext: detected.ext,
    userId: session.uploaderId,
  });

  const needsProcessing =
    !quarantined &&
    !session.sendAsDocument &&
    (category === "image" || category === "video" || category === "audio" || category === "voice");
  const availableImmediately =
    !needsProcessing || category === "image" || MEDIA_INLINE_SAFE_MIME.has(detected.mime);
  const status = quarantined ? "quarantined" : availableImmediately ? "ready" : "queued";

  let attachmentId: string;
  try {
    const attachment = await prisma.$transaction(async (tx) => {
      const created = await tx.mediaAttachment.create({
        data: {
          publicId: newPublicId(),
          uploaderId: session.uploaderId,
          workspaceId: session.workspaceId,
          dmConversationId: session.dmConversationId,
          channelId: session.channelId,
          originalFilename: session.clientFilename,
          sanitizedFilename: sanitized,
          clientMimeType: session.clientMimeType,
          detectedMimeType: detected.mime,
          mediaCategory: category,
          fileExtension: detected.ext,
          primaryBlobId: quarantined ? null : blob.id,
          originalBlobId: blob.id,
          originalSizeBytes: BigInt(buffer.length),
          optimizedSizeBytes: !quarantined && session.sendAsDocument ? BigInt(buffer.length) : null,
          checksumSha256: checksum,
          status,
          progress: quarantined ? 0 : availableImmediately ? 100 : 0,
          processingError: quarantined ? scan.reason ?? "File quarantined" : null,
          scanStatus: scan.status,
          scannedAt: scan.status === "unavailable" ? null : new Date(),
          scanError: scan.status === "unavailable" ? scan.reason?.slice(0, 500) : null,
          retentionState: quarantined ? "temporary" : "active",
          expiresAt: quarantined
            ? new Date(Date.now() + env.ATTACHMENTS_TEMP_RETENTION_HOURS * 3_600_000)
            : null,
          sendAsDocument: session.sendAsDocument,
          hasMacros: isMacroEnabledOffice(clientExt),
          referenceCount: 0,
        },
      });
      await finalizeUploadQuota(tx, session, quarantined ? 0n : BigInt(buffer.length));
      await tx.mediaUploadSession.update({
        where: { id: session.id },
        data: {
          status,
          receivedSizeBytes: BigInt(buffer.length),
          reservedSizeBytes: 0n,
          mediaAttachmentId: created.id,
          finalizedAt: new Date(),
        },
      });
      return created;
    });
    attachmentId = attachment.id;
  } catch (error) {
    await releaseBlob(blob.id);
    throw error;
  }

  increment("orrbit_media_attachments_finalized_total", {
    status,
  });
  if (quarantined) return;
  if (needsProcessing) {
    try {
      const jobId = await enqueueMediaJob({
        mediaAttachmentId: attachmentId,
        jobType: jobTypeForCategory(category),
      });
      if (env.MEDIA_INLINE_PROCESSING && category === "image") void runMediaJob(jobId);
    } catch (error) {
      await prisma.mediaAttachment.update({
        where: { id: attachmentId },
        data: {
          status: "failed",
          processingError: error instanceof Error ? error.message.slice(0, 1000) : "Queue failed",
        },
      });
    }
  } else if (
    category === "document" ||
    category === "archive" ||
    category === "other" ||
    session.sendAsDocument
  ) {
    const { enqueueDocumentEnrichment } = await import("./document-extract.service.js");
    void enqueueDocumentEnrichment(attachmentId);
  }
}

export function toSessionDTO(session: SessionWithRelations): MediaUploadSessionDTO {
  const indexes =
    session.chunks.length > 0
      ? session.chunks.map((chunk) => chunk.chunkIndex).sort((a, b) => a - b)
      : Array.isArray(session.receivedChunkIndexes)
        ? (session.receivedChunkIndexes as number[])
        : [];
  return {
    id: session.id,
    publicId: session.publicId,
    status: session.status as MediaUploadSessionDTO["status"],
    expectedSizeBytes: Number(session.expectedSizeBytes),
    receivedSizeBytes: Number(session.receivedSizeBytes),
    chunkSizeBytes: session.chunkSizeBytes,
    totalChunks: session.totalChunks,
    receivedChunkIndexes: indexes,
    expiresAt: session.expiresAt.toISOString(),
    attachment: session.mediaAttachment ? toMediaAttachmentDTO(session.mediaAttachment) : null,
  };
}
