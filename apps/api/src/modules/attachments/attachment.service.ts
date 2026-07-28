import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { randomBytes } from "node:crypto";
import type { MultipartFile } from "@fastify/multipart";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { encryptBuffer, decryptBuffer } from "../../lib/encryption.js";
import { NotFoundError, ForbiddenError } from "../../lib/errors.js";
import { requireChannelPermission } from "../../lib/permissions.js";
import { WORKSPACE_PERMISSIONS } from "@orrbit/shared";

const apiRoot = dirname(fileURLToPath(import.meta.url));
const attachmentRoot = join(resolve(apiRoot, "../../../", env.STORAGE_LOCAL_DIR), "attachments");

function ensureAttachmentDir(): void {
  if (!existsSync(attachmentRoot)) {
    mkdirSync(attachmentRoot, { recursive: true });
  }
}

function encryptedFilename(): string {
  return `${randomBytes(16).toString("hex")}.enc`;
}

async function readUploadBuffer(file: MultipartFile): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of file.file) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

export async function uploadMessageAttachment(
  userId: string,
  messageId: string,
  file: MultipartFile,
): Promise<{ id: string; originalName: string; mimeType: string; sizeBytes: number }> {
  const message = await prisma.message.findFirst({
    where: { id: messageId, deletedAt: null },
    select: {
      id: true,
      channelId: true,
      channel: { select: { workspaceId: true } },
    },
  });
  if (!message) throw new NotFoundError("Message not found");
  await requireChannelPermission(
    userId,
    message.channelId,
    WORKSPACE_PERMISSIONS.UPLOAD_FILES,
  );

  const buffer = await readUploadBuffer(file);
  const encrypted = encryptBuffer(buffer);
  ensureAttachmentDir();
  const filename = encryptedFilename();
  const encryptedPath = join(attachmentRoot, filename);
  writeFileSync(encryptedPath, encrypted.ciphertext);

  const attachment = await prisma.attachment.create({
    data: {
      messageId,
      workspaceId: message.channel.workspaceId,
      uploaderId: userId,
      originalName: file.filename,
      mimeType: file.mimetype,
      sizeBytes: buffer.length,
      encryptedPath: filename,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      encryptionKeyVersion: encrypted.keyVersion,
    },
    select: {
      id: true,
      originalName: true,
      mimeType: true,
      sizeBytes: true,
    },
  });

  return attachment;
}

export async function getAttachmentForDownload(userId: string, attachmentId: string) {
  const attachment = await prisma.attachment.findUnique({
    where: { id: attachmentId },
    include: {
      message: {
        select: { channelId: true, deletedAt: true },
      },
    },
  });
  if (!attachment) throw new NotFoundError("Attachment not found");

  if (attachment.message) {
    if (attachment.message.deletedAt) throw new NotFoundError("Attachment not found");
    await requireChannelPermission(
      userId,
      attachment.message.channelId,
      WORKSPACE_PERMISSIONS.DOWNLOAD_FILES,
    );
  } else if (attachment.uploaderId !== userId) {
    throw new ForbiddenError("You do not have access to this attachment");
  }

  const path = join(attachmentRoot, attachment.encryptedPath);
  if (!existsSync(path)) throw new NotFoundError("Attachment file missing");

  const ciphertext = readFileSync(path);
  const data = decryptBuffer({
    ciphertext,
    iv: attachment.iv,
    authTag: attachment.authTag,
    keyVersion: attachment.encryptionKeyVersion,
  });

  return {
    data,
    mimeType: attachment.mimeType,
    originalName: attachment.originalName,
  };
}

export async function deleteLegacyAttachmentPermanently(
  attachmentId: string,
): Promise<void> {
  const attachment = await prisma.attachment.findUnique({
    where: { id: attachmentId },
    select: { id: true, encryptedPath: true },
  });
  if (!attachment) return;
  const path = resolve(attachmentRoot, attachment.encryptedPath);
  if (!path.startsWith(resolve(attachmentRoot) + sep) && path !== resolve(attachmentRoot)) {
    throw new Error("Legacy attachment path escaped its storage root");
  }
  await rm(path, { force: true });
  await prisma.attachment.delete({ where: { id: attachment.id } });
}
