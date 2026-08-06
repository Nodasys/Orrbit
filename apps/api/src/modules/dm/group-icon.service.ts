import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { MultipartFile } from "@fastify/multipart";
import type { DmConversationDetailDTO } from "@orrbit/shared";
import { IMAGE_PROCESSED_MAX_BYTES } from "@orrbit/shared";
import { env, publicBaseUrl } from "../../config/env.js";
import { BadRequestError } from "../../lib/errors.js";
import { readMultipartBuffer, validateUploadedImageBuffer } from "../../lib/image-upload.js";
import { prisma } from "../../lib/prisma.js";
import { getConversation } from "./conversation.service.js";
import { emitDmConversationUpdated, emitDmGroupUpdated } from "./dm-emitter.js";
import { requireOwner } from "./group.service.js";
import { createSystemMessage } from "./message.service.js";

export const GROUP_ICON_MAX_BYTES = IMAGE_PROCESSED_MAX_BYTES;

const ICON_RULES = {
  maxBytes: GROUP_ICON_MAX_BYTES,
  minWidth: 128,
  minHeight: 128,
  maxWidth: 2048,
  maxHeight: 2048,
};

const iconDir = join(
  resolve(dirname(fileURLToPath(import.meta.url)), "../../../", env.STORAGE_LOCAL_DIR),
  "dm-group-icons",
);

function ensureIconDir(): void {
  if (!existsSync(iconDir)) mkdirSync(iconDir, { recursive: true });
}

function buildIconUrl(filename: string, version: string): string {
  return `${publicBaseUrl}/uploads/dm-group-icons/${filename}?v=${version}`;
}

function deleteIconsExcept(conversationId: string, keepFilename: string): void {
  if (!existsSync(iconDir)) return;
  for (const name of readdirSync(iconDir)) {
    if (name.startsWith(conversationId) && name !== keepFilename) {
      unlinkSync(join(iconDir, name));
    }
  }
}

async function broadcast(conversationId: string): Promise<void> {
  const members = await prisma.dmMember.findMany({
    where: { conversationId, leftAt: null },
    select: { userId: true },
  });
  await Promise.all(
    members.map(async ({ userId }) => {
      emitDmConversationUpdated(userId, await getConversation(userId, conversationId));
    }),
  );
}

export async function uploadGroupIcon(
  userId: string,
  conversationId: string,
  file: MultipartFile,
): Promise<DmConversationDetailDTO> {
  await requireOwner(userId, conversationId);
  if (file.file.truncated) {
    throw new BadRequestError(`Icon must be at most ${GROUP_ICON_MAX_BYTES / (1024 * 1024)} MB`);
  }
  const buffer = await readMultipartBuffer(file);
  const validated = validateUploadedImageBuffer(buffer, file.mimetype, ICON_RULES);
  ensureIconDir();
  const version = Date.now().toString();
  const filename = `${conversationId}-${randomUUID()}${validated.extension}`;
  const destination = join(iconDir, filename);
  writeFileSync(destination, buffer);
  const iconUrl = buildIconUrl(filename, version);
  try {
    await prisma.dmConversation.update({ where: { id: conversationId }, data: { iconUrl } });
  } catch (error) {
    if (existsSync(destination)) unlinkSync(destination);
    throw error;
  }
  deleteIconsExcept(conversationId, filename);
  const actor = await userLabel(userId);
  // ponytail: reuse group_renamed enum until a dedicated icon kind is migrated; client detects icon copy
  await createSystemMessage(
    conversationId,
    "group_renamed",
    `${actor} changed the group icon`,
    userId,
  );
  emitDmGroupUpdated(conversationId, { conversationId, iconUrl });
  await broadcast(conversationId);
  return getConversation(userId, conversationId);
}

async function userLabel(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { displayName: true, username: true },
  });
  return user?.displayName || user?.username || "Someone";
}

export async function removeGroupIcon(
  userId: string,
  conversationId: string,
): Promise<DmConversationDetailDTO> {
  await requireOwner(userId, conversationId);
  await prisma.dmConversation.update({
    where: { id: conversationId },
    data: { iconUrl: null },
  });
  deleteIconsExcept(conversationId, "");
  const actor = await userLabel(userId);
  await createSystemMessage(
    conversationId,
    "group_renamed",
    `${actor} removed the group icon`,
    userId,
  );
  emitDmGroupUpdated(conversationId, { conversationId, iconUrl: null });
  await broadcast(conversationId);
  return getConversation(userId, conversationId);
}
