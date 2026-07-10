import { createWriteStream, existsSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import type { MultipartFile } from "@fastify/multipart";
import type { ProfileDTO } from "@orrbit/shared";
import { env, publicBaseUrl } from "../../config/env.js";
import { BadRequestError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { recordAuditEvent } from "./audit.service.js";
import { getProfile, toProfileDTO } from "./account.service.js";

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Map<string, string>([
  ["image/png", ".png"],
  ["image/jpeg", ".jpg"],
  ["image/jpg", ".jpg"],
  ["image/webp", ".webp"],
]);

const avatarDir = join(
  resolve(dirname(fileURLToPath(import.meta.url)), "../../../", env.STORAGE_LOCAL_DIR),
  "avatars",
);

function ensureAvatarDir(): void {
  if (!existsSync(avatarDir)) {
    mkdirSync(avatarDir, { recursive: true });
  }
}

function avatarFilename(userId: string, extension: string): string {
  return `${userId}${extension}`;
}

function buildAvatarUrl(filename: string): string {
  return `${publicBaseUrl}/uploads/avatars/${filename}`;
}

function deleteExistingAvatars(userId: string): void {
  if (!existsSync(avatarDir)) return;
  for (const name of readdirSync(avatarDir)) {
    if (name.startsWith(userId)) {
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

  const extension = ALLOWED_MIME_TYPES.get(file.mimetype);
  if (!extension) {
    throw new BadRequestError("Avatar must be PNG, JPG, JPEG, or WEBP");
  }

  if (file.file.truncated) {
    throw new BadRequestError(`Avatar must be at most ${AVATAR_MAX_BYTES / (1024 * 1024)} MB`);
  }

  ensureAvatarDir();
  deleteExistingAvatars(userId);

  const filename = avatarFilename(userId, extension);
  const destination = join(avatarDir, filename);
  await pipeline(file.file, createWriteStream(destination));

  const avatarUrl = buildAvatarUrl(filename);
  const user = await prisma.user.update({
    where: { id: userId },
    data: { avatarUrl },
  });

  await recordAuditEvent({
    actorId: userId,
    action: "account.avatar_updated",
    targetType: "user",
    targetId: userId,
  });

  return toProfileDTO(user);
}

export async function removeAvatar(userId: string): Promise<ProfileDTO> {
  await requireActiveUserId(userId);
  deleteExistingAvatars(userId);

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
