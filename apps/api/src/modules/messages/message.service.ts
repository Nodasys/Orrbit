import {
  roleAtLeast,
  type CreateMessageInput,
  type ListMessagesQuery,
  type MessageDTO,
  type MessagePageDTO,
  type UpdateMessageInput,
} from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { toMessageDTO } from "../../lib/mappers.js";
import { toEncryptedMessageFields } from "../../lib/message-crypto.js";
import { ForbiddenError, NotFoundError } from "../../lib/errors.js";
import {
  requireChannelAccess,
  requireWorkspaceMembership,
} from "../../lib/permissions.js";
import {
  emitMessageDeleted,
  emitMessageNew,
  emitMessageUpdated,
} from "../../websocket/emitter.js";

const authorSelect = {
  id: true,
  displayName: true,
  avatarUrl: true,
} as const;

const messageSelect = {
  id: true,
  channelId: true,
  parentId: true,
  encryptedContent: true,
  contentIv: true,
  contentAuthTag: true,
  encryptionKeyVersion: true,
  editedAt: true,
  createdAt: true,
  updatedAt: true,
  author: { select: authorSelect },
} as const;

export async function listMessages(
  userId: string,
  channelId: string,
  query: ListMessagesQuery,
): Promise<MessagePageDTO> {
  await requireChannelAccess(userId, channelId);

  // Resolve the cursor: fetch messages created strictly before it.
  let cursorDate: Date | undefined;
  if (query.before) {
    const cursorMessage = await prisma.message.findFirst({
      where: { id: query.before, channelId },
      select: { createdAt: true },
    });
    if (cursorMessage) {
      cursorDate = cursorMessage.createdAt;
    }
  }

  const rows = await prisma.message.findMany({
    where: {
      channelId,
      deletedAt: null,
      ...(cursorDate ? { createdAt: { lt: cursorDate } } : {}),
    },
    // id tiebreak keeps ordering deterministic when timestamps collide.
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: query.limit + 1, // fetch one extra to detect more pages
    select: messageSelect,
  });

  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null;

  // Return oldest -> newest for natural chat rendering.
  const messages = page.reverse().map(toMessageDTO);
  return { messages, hasMore, nextCursor };
}

export async function createMessage(
  userId: string,
  channelId: string,
  input: CreateMessageInput,
): Promise<MessageDTO> {
  await requireChannelAccess(userId, channelId);

  const message = await prisma.message.create({
    data: {
      channelId,
      authorId: userId,
      parentId: input.parentId ?? null,
      ...toEncryptedMessageFields(input.content),
    },
    select: messageSelect,
  });

  const dto = toMessageDTO(message);
  emitMessageNew(channelId, dto);
  return dto;
}

export async function updateMessage(
  userId: string,
  messageId: string,
  input: UpdateMessageInput,
): Promise<MessageDTO> {
  const existing = await prisma.message.findFirst({
    where: { id: messageId, deletedAt: null },
    select: { id: true, authorId: true, channelId: true },
  });
  if (!existing) {
    throw new NotFoundError("Message not found");
  }

  // Confirm channel access, then enforce author-only editing.
  await requireChannelAccess(userId, existing.channelId);
  if (existing.authorId !== userId) {
    throw new ForbiddenError("You can only edit your own messages");
  }

  const updated = await prisma.message.update({
    where: { id: messageId },
    data: { ...toEncryptedMessageFields(input.content), editedAt: new Date() },
    select: messageSelect,
  });

  const dto = toMessageDTO(updated);
  emitMessageUpdated(existing.channelId, dto);
  return dto;
}

export async function deleteMessage(userId: string, messageId: string): Promise<void> {
  const existing = await prisma.message.findFirst({
    where: { id: messageId, deletedAt: null },
    select: { id: true, authorId: true, channelId: true },
  });
  if (!existing) {
    throw new NotFoundError("Message not found");
  }

  const access = await requireChannelAccess(userId, existing.channelId);

  // Authors can delete their own messages; workspace admins/owners can moderate.
  const isAuthor = existing.authorId === userId;
  if (!isAuthor) {
    const membership = await requireWorkspaceMembership(userId, access.workspaceId);
    if (!roleAtLeast(membership.role, "admin")) {
      throw new ForbiddenError("You can only delete your own messages");
    }
  }

  await prisma.message.update({
    where: { id: messageId },
    data: { deletedAt: new Date() },
  });

  emitMessageDeleted(existing.channelId, messageId);
}
