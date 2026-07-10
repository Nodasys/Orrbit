import {
  WORKSPACE_PERMISSIONS,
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
  requireWorkspacePermission,
  requireWorkspaceUsers,
} from "../../lib/permissions.js";
import {
  emitMessageDeleted,
  emitMessageNew,
  emitMessageUpdated,
} from "../../websocket/emitter.js";
import {
  getAccessibleChannelIds,
  getMemberDisplayNames,
  mentionMessageSelect,
} from "./mention.service.js";
import { attachLinkPreviewsToMessage } from "../links/link-preview.service.js";
import { indexMessageLinks } from "../links/message-link.service.js";
import type { CreateGifMessageInput } from "@orrbit/shared";
import {
  assertInternalGifExists,
  recordInternalGifUse,
} from "../gifs/gif-library.service.js";
import { recordRecentGif } from "../gifs/gif-recent.service.js";
import { resolveGifContext } from "../gifs/providers/resolve.js";

const authorSelect = {
  id: true,
  displayName: true,
  avatarUrl: true,
} as const;

async function validateChannelReferences(
  userId: string,
  workspaceId: string,
  channelIds: string[],
): Promise<void> {
  const uniqueIds = [...new Set(channelIds)];
  if (uniqueIds.length === 0) return;

  const count = await prisma.channel.count({
    where: {
      id: { in: uniqueIds },
      workspaceId,
      deletedAt: null,
    },
  });
  if (count !== uniqueIds.length) {
    throw new NotFoundError(
      "One or more referenced channels do not belong to this workspace",
    );
  }

  for (const channelId of uniqueIds) {
    await requireChannelAccess(userId, channelId);
  }
}

export async function listMessages(
  userId: string,
  channelId: string,
  query: ListMessagesQuery,
): Promise<MessagePageDTO> {
  const access = await requireChannelAccess(userId, channelId);

  let cursorDate: Date | undefined;
  let afterDate: Date | undefined;
  if (query.before) {
    const cursorMessage = await prisma.message.findFirst({
      where: { id: query.before, channelId },
      select: { createdAt: true },
    });
    if (cursorMessage) {
      cursorDate = cursorMessage.createdAt;
    }
  }
  if (query.after) {
    const afterMessage = await prisma.message.findFirst({
      where: { id: query.after, channelId },
      select: { createdAt: true },
    });
    if (afterMessage) {
      afterDate = afterMessage.createdAt;
    }
  }

  const [rows, accessibleChannelIds, memberDisplayNames] = await Promise.all([
    prisma.message.findMany({
      where: {
        channelId,
        deletedAt: null,
        ...(cursorDate ? { createdAt: { lt: cursorDate } } : {}),
        ...(afterDate ? { createdAt: { gt: afterDate } } : {}),
      },
      orderBy: afterDate
        ? [{ createdAt: "asc" }, { id: "asc" }]
        : [{ createdAt: "desc" }, { id: "desc" }],
      take: query.limit + 1,
      select: mentionMessageSelect,
    }),
    getAccessibleChannelIds(userId, access.workspaceId),
    getMemberDisplayNames(access.workspaceId),
  ]);

  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null;

  const messages = afterDate
    ? page.map((row) => toMessageDTO(row, { accessibleChannelIds, memberDisplayNames }))
    : page
        .reverse()
        .map((row) => toMessageDTO(row, { accessibleChannelIds, memberDisplayNames }));
  return { messages, hasMore, nextCursor };
}

export async function createGifMessage(
  userId: string,
  channelId: string,
  input: CreateGifMessageInput,
): Promise<MessageDTO> {
  const access = await requireChannelAccess(userId, channelId);
  await requireWorkspacePermission(userId, access.workspaceId, WORKSPACE_PERMISSIONS.USE_GIFS);
  const context = await resolveGifContext(access.workspaceId);
  if (!context.gifsEnabled || context.configuredMode === "disabled") {
    throw new ForbiddenError("GIFs are disabled in this workspace");
  }

  if (input.provider === "internal" && input.internalGifId) {
    await assertInternalGifExists(access.workspaceId, input.internalGifId);
  }

  const message = await prisma.$transaction(async (tx) => {
    const created = await tx.message.create({
      data: {
        channelId,
        authorId: userId,
        parentId: input.parentId ?? null,
        type: "gif",
        ...toEncryptedMessageFields(input.title ?? "GIF"),
        gifEmbed: {
          create: {
            type: "gif",
            provider: input.provider,
            providerGifId: input.providerGifId ?? null,
            internalGifId: input.internalGifId ?? null,
            title: input.title ?? null,
            originalUrl: input.originalUrl,
            previewUrl: input.previewUrl,
            width: input.width ?? null,
            height: input.height ?? null,
          },
        },
      },
      select: mentionMessageSelect,
    });
    return created;
  });

  if (input.provider === "internal" && input.internalGifId) {
    await recordInternalGifUse(access.workspaceId, input.internalGifId);
  }
  await recordRecentGif(userId, access.workspaceId, {
    provider: input.provider,
    providerGifId: input.providerGifId ?? null,
    internalGifId: input.internalGifId ?? null,
  });

  const [accessibleChannelIds, memberDisplayNames] = await Promise.all([
    getAccessibleChannelIds(userId, access.workspaceId),
    getMemberDisplayNames(access.workspaceId),
  ]);

  const dto = toMessageDTO(message, { accessibleChannelIds, memberDisplayNames });
  emitMessageNew(channelId, dto);
  return dto;
}

export async function createMessage(
  userId: string,
  channelId: string,
  input: CreateMessageInput,
): Promise<MessageDTO> {
  const access = await requireChannelAccess(userId, channelId);
  const mentionedUserIds = [...new Set(input.mentionedUserIds ?? [])];
  const mentionedChannelIds = [...new Set(input.mentionedChannelIds ?? [])];

  await requireWorkspaceUsers(access.workspaceId, mentionedUserIds);
  await validateChannelReferences(userId, access.workspaceId, mentionedChannelIds);

  const message = await prisma.$transaction(async (tx) => {
    const created = await tx.message.create({
      data: {
        channelId,
        authorId: userId,
        type: "text",
        parentId: input.parentId ?? null,
        ...toEncryptedMessageFields(input.content),
        mentions:
          mentionedUserIds.length > 0
            ? {
                create: mentionedUserIds.map((mentionedUserId) => ({
                  mentionedUserId,
                  mentionedByUserId: userId,
                  workspaceId: access.workspaceId,
                  channelId,
                })),
              }
            : undefined,
        channelReferences:
          mentionedChannelIds.length > 0
            ? {
                create: mentionedChannelIds.map((referencedChannelId) => ({
                  channelId: referencedChannelId,
                  workspaceId: access.workspaceId,
                })),
              }
            : undefined,
      },
      select: mentionMessageSelect,
    });
    return created;
  });

  const [accessibleChannelIds, memberDisplayNames] = await Promise.all([
    getAccessibleChannelIds(userId, access.workspaceId),
    getMemberDisplayNames(access.workspaceId),
  ]);

  const dto = toMessageDTO(message, { accessibleChannelIds, memberDisplayNames });
  emitMessageNew(channelId, dto);
  void indexMessageLinks({
    messageId: message.id,
    workspaceId: access.workspaceId,
    channelId,
    content: input.content,
  }).catch(() => undefined);
  void attachLinkPreviewsToMessage(
    message.id,
    channelId,
    access.workspaceId,
    userId,
    input.content,
  ).catch(() => undefined);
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

  const access = await requireChannelAccess(userId, existing.channelId);
  if (existing.authorId !== userId) {
    throw new ForbiddenError("You can only edit your own messages");
  }

  const updated = await prisma.message.update({
    where: { id: messageId },
    data: { ...toEncryptedMessageFields(input.content), editedAt: new Date() },
    select: mentionMessageSelect,
  });

  const [accessibleChannelIds, memberDisplayNames] = await Promise.all([
    getAccessibleChannelIds(userId, access.workspaceId),
    getMemberDisplayNames(access.workspaceId),
  ]);

  const dto = toMessageDTO(updated, { accessibleChannelIds, memberDisplayNames });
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
