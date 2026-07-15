import { randomUUID } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { MultipartFile } from "@fastify/multipart";
import type { ProfileDTO } from "@orrbit/shared";
import { IMAGE_PROCESSED_MAX_BYTES } from "@orrbit/shared";
import { env, publicBaseUrl } from "../../config/env.js";
import { BadRequestError } from "../../lib/errors.js";
import {
  readMultipartBuffer,
  validateUploadedImageBuffer,
} from "../../lib/image-upload.js";
import { prisma } from "../../lib/prisma.js";
import { recordAuditEvent } from "./audit.service.js";
import { getProfile, toProfileDTO } from "./account.service.js";

export const AVATAR_MAX_BYTES = IMAGE_PROCESSED_MAX_BYTES;

const AVATAR_RULES = {
  maxBytes: AVATAR_MAX_BYTES,
  minWidth: 128,
  minHeight: 128,
  maxWidth: 2048,
  maxHeight: 2048,
};

const avatarDir = join(
  resolve(dirname(fileURLToPath(import.meta.url)), "../../../", env.STORAGE_LOCAL_DIR),
  "avatars",
);

function ensureAvatarDir(): void {
  if (!existsSync(avatarDir)) {
    mkdirSync(avatarDir, { recursive: true });
  }
}

function buildAvatarUrl(filename: string, version: string): string {
  return `${publicBaseUrl}/uploads/avatars/${filename}?v=${version}`;
}

function deleteAvatarsExcept(userId: string, keepFilename: string): void {
  if (!existsSync(avatarDir)) return;
  for (const name of readdirSync(avatarDir)) {
    if (name.startsWith(userId) && name !== keepFilename) {
      unlinkSync(join(avatarDir, name));
    }
  }
}

async function requireActiveUserId(userId: string): Promise<void> {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null, disabledAt: null },
    select: { id: true },
  });
  if (!user) throw new BadRequestError("User not found");
}

export async function uploadAvatar(
  userId: string,
  file: MultipartFile,
): Promise<ProfileDTO> {
  await requireActiveUserId(userId);

  if (file.file.truncated) {
    throw new BadRequestError(`Avatar must be at most ${AVATAR_MAX_BYTES / (1024 * 1024)} MB`);
  }

  const buffer = await readMultipartBuffer(file);
  const validated = validateUploadedImageBuffer(buffer, file.mimetype, AVATAR_RULES);

  ensureAvatarDir();
  const version = Date.now().toString();
  const filename = `${userId}-${randomUUID()}${validated.extension}`;
  const destination = join(avatarDir, filename);
  writeFileSync(destination, buffer);

  const avatarUrl = buildAvatarUrl(filename, version);
  let user;
  try {
    user = await prisma.user.update({
      where: { id: userId },
      data: { avatarUrl },
    });
  } catch (error) {
    if (existsSync(destination)) unlinkSync(destination);
    throw error;
  }

  deleteAvatarsExcept(userId, filename);

  await recordAuditEvent({
    actorId: userId,
    action: "account.avatar_updated",
    targetType: "user",
    targetId: userId,
    metadata: {
      width: validated.width,
      height: validated.height,
      format: validated.extension.replace(".", ""),
      sizeBytes: validated.sizeBytes,
    },
  });

  return toProfileDTO(user);
}

export async function removeAvatar(userId: string): Promise<ProfileDTO> {
  await requireActiveUserId(userId);
  deleteAvatarsExcept(userId, "");

  const user = await prisma.user.update({
    where: { id: userId },
    data: { avatarUrl: null },
  });

  await recordAuditEvent({
    actorId: userId,
    action: "account.avatar_removed",
    targetType: "user",
    targetId: userId,
  });

  return toProfileDTO(user);
}

export async function getAvatarProfile(userId: string): Promise<ProfileDTO> {
  return getProfile(userId);
}
