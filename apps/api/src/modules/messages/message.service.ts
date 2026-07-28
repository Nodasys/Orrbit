import {
  LIMITS,
  WORKSPACE_PERMISSIONS,
  excerptForSnapshot,
  redactSpoilers,
  type CreateMessageInput,
  type ListMessagesQuery,
  type MessageDTO,
  type MessagePageDTO,
  type UpdateMessageInput,
} from "@orrbit/shared";
import type { Prisma } from "@prisma/client";
import {
  getIdempotentMessageId,
  rememberIdempotentMessageId,
} from "../../lib/message-idempotency.js";
import { prisma } from "../../lib/prisma.js";
import { increment } from "../../lib/metrics.js";
import { toMessageDTO } from "../../lib/mappers.js";
import { decryptMessageContent, toEncryptedMessageFields } from "../../lib/message-crypto.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../lib/errors.js";
import { env } from "../../config/env.js";
import { enforceMessageAbuse } from "../../lib/abuse.js";
import {
  assertCanEditChannelMessage,
  createRevisionFromChannelMessage,
} from "./revision.service.js";
import {
  requireChannelAccess,
  requireChannelPermission,
  requireWorkspacePermission,
  requireWorkspaceUsers,
} from "../../lib/permissions.js";
import {
  appendSyncEvent,
  dispatchSyncEvent,
} from "../sync/sync.service.js";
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
import {
  getThreadParticipants,
  getThreadUnreadCount,
  markThreadRead,
  upsertThreadParticipant,
} from "./thread.service.js";
import type { ListThreadRepliesQuery } from "@orrbit/shared";

type MentionMessageRow = Prisma.MessageGetPayload<{ select: typeof mentionMessageSelect }>;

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

async function resolveThreadRootId(messageId: string): Promise<string> {
  const message = await prisma.message.findFirst({
    where: { id: messageId, deletedAt: null },
    select: { id: true, parentId: true },
  });
  if (!message) throw new NotFoundError("Message not found");
  return message.parentId ?? message.id;
}

async function validateReplyTarget(
  userId: string,
  channelId: string,
  replyToMessageId: string,
): Promise<void> {
  const target = await prisma.message.findFirst({
    where: { id: replyToMessageId, channelId, deletedAt: null },
    select: { id: true, parentId: true },
  });
  if (!target) throw new NotFoundError("Referenced message not found");
  if (target.parentId) {
    throw new BadRequestError("Cannot inline-reply to a thread reply");
  }
  await requireChannelAccess(userId, channelId);
}

async function validateThreadRoot(
  userId: string,
  channelId: string,
  threadRootMessageId: string,
): Promise<void> {
  const root = await prisma.message.findFirst({
    where: { id: threadRootMessageId, channelId, deletedAt: null, parentId: null },
    select: { id: true },
  });
  if (!root) throw new NotFoundError("Thread root message not found");
  await requireChannelAccess(userId, channelId);
}

async function mapMessagesForUser(
  userId: string,
  workspaceId: string,
  rows: MentionMessageRow[],
) {
  const messageIds = rows.map((row) => row.id);
  const [accessibleChannelIds, memberDisplayNames, pinRows, saveRows] = await Promise.all([
    getAccessibleChannelIds(userId, workspaceId),
    getMemberDisplayNames(workspaceId),
    messageIds.length === 0
      ? Promise.resolve([] as { messageId: string }[])
      : prisma.channelPinnedMessage.findMany({
          where: { messageId: { in: messageIds } },
          select: { messageId: true },
        }),
    messageIds.length === 0
      ? Promise.resolve([] as { messageId: string }[])
      : prisma.channelSavedMessage.findMany({
          where: { userId, messageId: { in: messageIds } },
          select: { messageId: true },
        }),
  ]);
  const pinnedIds = new Set(pinRows.map((row) => row.messageId));
  const savedIds = new Set(saveRows.map((row) => row.messageId));

  const rootIds = rows
    .filter((row) => row.parentId === null && (row.threadReplyCount ?? 0) > 0)
    .map((row) => row.id);

  const participantsByRoot = new Map<string, Awaited<ReturnType<typeof getThreadParticipants>>>();
  const unreadByRoot = new Map<string, number>();
  await Promise.all(
    rootIds.map(async (rootId) => {
      const [participants, row] = await Promise.all([
        getThreadParticipants(rootId),
        Promise.resolve(rows.find((item) => item.id === rootId)),
      ]);
      participantsByRoot.set(rootId, participants);
      if (row?.lastThreadReplyAt) {
        unreadByRoot.set(
          rootId,
          await getThreadUnreadCount(userId, rootId, row.lastThreadReplyAt),
        );
      }
    }),
  );

  const temporaryByMessage = new Map<string, import("@orrbit/shared").TemporaryPolicyDTO>();
  if (messageIds.length > 0) {
    const policies = await prisma.temporaryMessagePolicy.findMany({
      where: { channelMessageId: { in: messageIds } },
      include: { views: { where: { viewerId: userId }, take: 1 } },
    });
    for (const policy of policies) {
      if (!policy.channelMessageId) continue;
      const viewerHasOpened = policy.views.length > 0;
      const expired =
        policy.state === "expired" ||
        policy.state === "deleted" ||
        policy.state === "pending_deletion" ||
        (policy.expiresAt != null && policy.expiresAt <= new Date());
      const canOpen =
        !expired &&
        (policy.authorId === userId ||
          policy.kind !== "view_once" ||
          !viewerHasOpened);
      temporaryByMessage.set(policy.channelMessageId, {
        id: policy.id,
        kind: policy.kind,
        durationSec: policy.durationSec,
        timerStartsOn: policy.timerStartsOn === "first_view" ? "first_view" : "send",
        state: policy.state,
        expiresAt: policy.expiresAt?.toISOString() ?? null,
        viewerHasOpened,
        canOpen,
        externalCaptureDisclaimer: true,
      });
    }
  }

  return rows.map((row) => ({
    ...toMessageDTO(row, {
      accessibleChannelIds,
      memberDisplayNames,
      currentUserId: userId,
      threadParticipants: participantsByRoot.get(row.id),
      threadUnreadCount: unreadByRoot.get(row.id),
    }),
    temporary: temporaryByMessage.get(row.id) ?? null,
    pinnedByMe: pinnedIds.has(row.id),
    savedByMe: savedIds.has(row.id),
  }));
}

export async function listMessages(
  userId: string,
  channelId: string,
  query: ListMessagesQuery,
): Promise<MessagePageDTO> {
  const access = await requireChannelAccess(userId, channelId);
  await requireChannelPermission(
    userId,
    channelId,
    WORKSPACE_PERMISSIONS.READ_MESSAGE_HISTORY,
  );

  if (query.around) {
    const anchor = await prisma.message.findFirst({
      where: { id: query.around, channelId, parentId: null, deletedAt: null },
      select: { createdAt: true },
    });
    if (!anchor) throw new NotFoundError("Message not found");
    const half = Math.max(1, Math.floor(query.limit / 2));
    const [before, afterIncl] = await Promise.all([
      prisma.message.findMany({
        where: { channelId, deletedAt: null, parentId: null, createdAt: { lt: anchor.createdAt } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: half,
        select: mentionMessageSelect,
      }),
      prisma.message.findMany({
        where: { channelId, deletedAt: null, parentId: null, createdAt: { gte: anchor.createdAt } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: half + 1,
        select: mentionMessageSelect,
      }),
    ]);
    const ordered = [...before.reverse(), ...afterIncl];
    const messages = await mapMessagesForUser(userId, access.workspaceId, ordered);
    return { messages, hasMore: before.length === half, nextCursor: messages[0]?.id ?? null };
  }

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

  const rows = await prisma.message.findMany({
      where: {
        channelId,
        deletedAt: null,
        parentId: null,
        ...(cursorDate ? { createdAt: { lt: cursorDate } } : {}),
        ...(afterDate ? { createdAt: { gt: afterDate } } : {}),
      },
      orderBy: afterDate
        ? [{ createdAt: "asc" }, { id: "asc" }]
        : [{ createdAt: "desc" }, { id: "desc" }],
      take: query.limit + 1,
    select: mentionMessageSelect,
  });

  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null;

  const ordered = afterDate ? page : [...page].reverse();
  const messages = await mapMessagesForUser(userId, access.workspaceId, ordered);
  return { messages, hasMore, nextCursor };
}

export async function listThreadReplies(
  userId: string,
  threadRootMessageId: string,
  query: ListThreadRepliesQuery,
): Promise<MessagePageDTO> {
  const root = await prisma.message.findFirst({
    where: { id: threadRootMessageId, parentId: null },
    select: { id: true, channelId: true, parentId: true },
  });
  if (!root) throw new NotFoundError("Thread not found");

  const access = await requireChannelAccess(userId, root.channelId);
  await requireChannelPermission(
    userId,
    root.channelId,
    WORKSPACE_PERMISSIONS.READ_MESSAGE_HISTORY,
  );
  const rootId = root.id;

  let cursorDate: Date | undefined;
  let afterDate: Date | undefined;
  if (query.before) {
    const cursorMessage = await prisma.message.findFirst({
      where: { id: query.before, parentId: rootId },
      select: { createdAt: true },
    });
    if (cursorMessage) cursorDate = cursorMessage.createdAt;
  }
  if (query.after) {
    const afterMessage = await prisma.message.findFirst({
      where: { id: query.after, parentId: rootId },
      select: { createdAt: true },
    });
    if (afterMessage) afterDate = afterMessage.createdAt;
  }

  const rows = await prisma.message.findMany({
    where: {
      parentId: rootId,
      deletedAt: null,
      ...(cursorDate ? { createdAt: { lt: cursorDate } } : {}),
      ...(afterDate ? { createdAt: { gt: afterDate } } : {}),
    },
    orderBy: afterDate
      ? [{ createdAt: "asc" }, { id: "asc" }]
      : [{ createdAt: "desc" }, { id: "desc" }],
    take: query.limit + 1,
    select: mentionMessageSelect,
  });

  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null;
  const ordered = afterDate ? page : [...page].reverse();
  const messages = await mapMessagesForUser(userId, access.workspaceId, ordered);
  await markThreadRead(userId, rootId);
  return { messages, hasMore, nextCursor };
}

export async function getThreadRootMessage(
  userId: string,
  threadRootMessageId: string,
): Promise<MessageDTO> {
  const root = await prisma.message.findFirst({
    where: { id: threadRootMessageId, parentId: null },
    select: mentionMessageSelect,
  });
  if (!root) throw new NotFoundError("Thread not found");
  const access = await requireChannelAccess(userId, root.channelId);
  await requireChannelPermission(
    userId,
    root.channelId,
    WORKSPACE_PERMISSIONS.READ_MESSAGE_HISTORY,
  );
  const [messages] = await Promise.all([
    mapMessagesForUser(userId, access.workspaceId, [root]),
    markThreadRead(userId, threadRootMessageId),
  ]);
  return messages[0]!;
}

export async function finalizeMessageDto(
  userId: string,
  workspaceId: string,
  message: MentionMessageRow,
): Promise<MessageDTO> {
  const [dto] = await mapMessagesForUser(userId, workspaceId, [message]);
  return dto!;
}

async function resolveAttachmentSpoilers(
  attachmentIds: string[],
  explicit?: boolean[],
): Promise<boolean[]> {
  if (explicit && explicit.length === attachmentIds.length) return explicit;
  const sessions = await prisma.mediaUploadSession.findMany({
    where: { mediaAttachmentId: { in: attachmentIds } },
    select: { mediaAttachmentId: true, spoiler: true },
  });
  const byId = new Map(sessions.map((s) => [s.mediaAttachmentId!, s.spoiler]));
  return attachmentIds.map((id) => byId.get(id) ?? false);
}

export async function createThreadReply(
  userId: string,
  channelId: string,
  threadRootMessageId: string,
  input: Omit<CreateMessageInput, "parentId" | "replyToMessageId">,
): Promise<MessageDTO> {
  await validateThreadRoot(userId, channelId, threadRootMessageId);
  return createMessage(userId, channelId, {
    ...input,
    parentId: threadRootMessageId,
  });
}

export async function createGifMessage(
  userId: string,
  channelId: string,
  input: CreateGifMessageInput,
): Promise<MessageDTO> {
  const access = await requireChannelAccess(userId, channelId);
  await requireChannelPermission(
    userId,
    channelId,
    input.parentId
      ? WORKSPACE_PERMISSIONS.CREATE_THREADS
      : WORKSPACE_PERMISSIONS.SEND_MESSAGES,
  );
  await requireWorkspacePermission(userId, access.workspaceId, WORKSPACE_PERMISSIONS.USE_GIFS);
  const context = await resolveGifContext(access.workspaceId);
  if (!context.gifsEnabled || context.configuredMode === "disabled") {
    throw new ForbiddenError("GIFs are disabled in this workspace");
  }

  if (input.provider === "internal" && input.internalGifId) {
    await assertInternalGifExists(access.workspaceId, input.internalGifId);
  }

  if (input.parentId) {
    await validateThreadRoot(userId, channelId, input.parentId);
  }

  const { message, syncEventId } = await prisma.$transaction(async (tx) => {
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
    if (input.parentId) {
      await tx.message.update({
        where: { id: input.parentId },
        data: {
          threadReplyCount: { increment: 1 },
          lastThreadReplyAt: new Date(),
        },
      });
    }
    const event = await appendSyncEvent(tx, {
      scopeKind: "workspace",
      scopeId: access.workspaceId,
      workspaceId: access.workspaceId,
      type: input.parentId ? "thread.reply.created" : "message.created",
      entityType: "message",
      entityId: created.id,
      entityVersion: created.version,
      actorId: userId,
      payload: { channelId, parentId: input.parentId ?? null },
    });
    return { message: created, syncEventId: event.id };
  });

  if (input.parentId) {
    await upsertThreadParticipant(userId, input.parentId);
  }

  if (input.provider === "internal" && input.internalGifId) {
    await recordInternalGifUse(access.workspaceId, input.internalGifId);
  }
  await recordRecentGif(userId, access.workspaceId, {
    provider: input.provider,
    providerGifId: input.providerGifId ?? null,
    internalGifId: input.internalGifId ?? null,
  });

  const dto = await finalizeMessageDto(userId, access.workspaceId, message);
  await dispatchSyncEvent(syncEventId);
  return dto;
}

export async function createMessage(
  userId: string,
  channelId: string,
  input: CreateMessageInput,
): Promise<MessageDTO> {
  const access = await requireChannelAccess(userId, channelId);
  await requireChannelPermission(
    userId,
    channelId,
    input.parentId
      ? WORKSPACE_PERMISSIONS.CREATE_THREADS
      : WORKSPACE_PERMISSIONS.SEND_MESSAGES,
  );

  if (input.clientMessageId) {
    const existingId = await getIdempotentMessageId(userId, channelId, input.clientMessageId);
    if (existingId) {
      const existing = await prisma.message.findFirst({
        where: { id: existingId, channelId, authorId: userId, deletedAt: null },
        select: mentionMessageSelect,
      });
      if (existing) {
        increment("orrbit_message_idempotency_hits_total");
        return finalizeMessageDto(userId, access.workspaceId, existing);
      }
    }
    const existing = await prisma.message.findFirst({
      where: {
        authorId: userId,
        channelId,
        clientMessageId: input.clientMessageId,
        deletedAt: null,
      },
      select: mentionMessageSelect,
    });
    if (existing) {
      increment("orrbit_message_idempotency_hits_total");
      return finalizeMessageDto(userId, access.workspaceId, existing);
    }
  }

  const mentionedUserIds = [...new Set(input.mentionedUserIds ?? [])];
  const mentionedChannelIds = [...new Set(input.mentionedChannelIds ?? [])];
  await enforceMessageAbuse({
    userId,
    scopeId: channelId,
    content: input.content,
    mentionCount: mentionedUserIds.length,
  });

  await requireWorkspaceUsers(access.workspaceId, mentionedUserIds);
  await validateChannelReferences(userId, access.workspaceId, mentionedChannelIds);

  if (input.replyToMessageId) {
    await validateReplyTarget(userId, channelId, input.replyToMessageId);
  }
  if (input.parentId) {
    await validateThreadRoot(userId, channelId, input.parentId);
  }

  const attachmentIds = input.attachmentIds ?? [];
  if (attachmentIds.length > 0) {
    const attachments = await prisma.mediaAttachment.findMany({
      where: {
        id: { in: attachmentIds },
        uploaderId: userId,
        deletedAt: null,
        retentionState: "active",
        scanStatus: { in: ["clean", "unavailable"] },
        status: { in: ["ready", "queued", "processing"] },
        OR: [{ channelId }, { channelId: null }],
      },
    });
    if (attachments.length !== attachmentIds.length) {
      throw new BadRequestError("One or more attachments are invalid");
    }
  }

  const content = (input.content ?? "").trim();
  const quotedMessageIds = input.quotedMessageIds ?? [];
  if (quotedMessageIds.length > env.CHANNEL_MULTI_SELECT_LIMIT) {
    throw new BadRequestError(`Too many quotations (max ${env.CHANNEL_MULTI_SELECT_LIMIT})`);
  }
  const quoteRows =
    quotedMessageIds.length > 0
      ? await prisma.message.findMany({
          where: {
            id: { in: quotedMessageIds },
            channelId,
            deletedAt: null,
          },
          select: {
            id: true,
            authorId: true,
            encryptedContent: true,
            contentIv: true,
            contentAuthTag: true,
            encryptionKeyVersion: true,
          },
        })
      : [];
  if (quoteRows.length !== quotedMessageIds.length) {
    throw new BadRequestError("One or more quoted messages are invalid");
  }
  const quoteById = new Map(quoteRows.map((q) => [q.id, q]));
  const spoilers = await resolveAttachmentSpoilers(attachmentIds, input.attachmentSpoilers);

  let message: MentionMessageRow;
  let syncEventId: string | null = null;
  try {
    message = await prisma.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: {
          channelId,
          authorId: userId,
          clientMessageId: input.clientMessageId ?? null,
        type: "text",
        parentId: input.parentId ?? null,
        replyToMessageId: input.replyToMessageId ?? null,
        ...toEncryptedMessageFields(content),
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
      select: { id: true },
    });

    for (let i = 0; i < quotedMessageIds.length; i++) {
      const quotedId = quotedMessageIds[i]!;
      const quoted = quoteById.get(quotedId)!;
      const plain = decryptMessageContent(quoted);
      await tx.messageQuotation.create({
        data: {
          messageId: created.id,
          quotedMessageId: quotedId,
          sortOrder: i,
          snapshotExcerpt: excerptForSnapshot(plain, LIMITS.MESSAGE_QUOTE_EXCERPT_MAX),
          snapshotAuthorId: quoted.authorId,
        },
      });
    }

    for (let i = 0; i < attachmentIds.length; i++) {
      const mediaAttachmentId = attachmentIds[i]!;
      await tx.mediaMessageLink.create({
        data: {
          mediaAttachmentId,
          channelMessageId: created.id,
          sortOrder: i,
          caption: input.captions?.[i] ?? null,
          isSpoiler: spoilers[i] ?? false,
        },
      });
      await tx.mediaAttachment.update({
        where: { id: mediaAttachmentId },
        data: {
          channelId,
          referenceCount: { increment: 1 },
        },
      });
    }

    if (input.parentId) {
      await tx.message.update({
        where: { id: input.parentId },
        data: {
          threadReplyCount: { increment: 1 },
          lastThreadReplyAt: new Date(),
        },
      });
    }

      const result = await tx.message.findUniqueOrThrow({
        where: { id: created.id },
        select: mentionMessageSelect,
      });
      const event = await appendSyncEvent(tx, {
        scopeKind: "workspace",
        scopeId: access.workspaceId,
        workspaceId: access.workspaceId,
        type: input.parentId ? "thread.reply.created" : "message.created",
        entityType: "message",
        entityId: result.id,
        entityVersion: result.version,
        actorId: userId,
        payload: {
          channelId,
          parentId: input.parentId ?? null,
          clientMessageId: input.clientMessageId ?? null,
        },
      });
      syncEventId = event.id;
      return result;
    });
  } catch (error) {
    if (input.clientMessageId && (error as { code?: string }).code === "P2002") {
      const existing = await prisma.message.findFirst({
        where: {
          authorId: userId,
          channelId,
          clientMessageId: input.clientMessageId,
          deletedAt: null,
        },
        select: mentionMessageSelect,
      });
      if (existing) {
        increment("orrbit_message_idempotency_hits_total");
        return finalizeMessageDto(userId, access.workspaceId, existing);
      }
    }
    throw error;
  }

  if (input.parentId) {
    await upsertThreadParticipant(userId, input.parentId);
  }

  const dto = await finalizeMessageDto(userId, access.workspaceId, message);
  if (syncEventId) await dispatchSyncEvent(syncEventId);
  if (input.temporary) {
    const { createTemporaryPolicyForMessage } = await import("../composer/temporary.service.js");
    dto.temporary = await createTemporaryPolicyForMessage({
      authorId: userId,
      channelMessageId: message.id,
      temporary: input.temporary,
    });
  }
  void indexMessageLinks({
    messageId: message.id,
    workspaceId: access.workspaceId,
    channelId,
    content,
  }).catch(() => undefined);
  void attachLinkPreviewsToMessage(
    message.id,
    channelId,
    access.workspaceId,
    userId,
    content,
  ).catch(() => undefined);
  if (input.clientMessageId) {
    await rememberIdempotentMessageId(userId, channelId, input.clientMessageId, message.id);
  }
  increment("orrbit_messages_accepted_total");

  let replyToAuthorId: string | null = null;
  if (input.replyToMessageId) {
    const replyTarget = await prisma.message.findFirst({
      where: { id: input.replyToMessageId },
      select: { authorId: true },
    });
    replyToAuthorId = replyTarget?.authorId ?? null;
  }

  void import("../notifications/notification.service.js")
    .then(({ notifyMessageRecipients }) =>
      notifyMessageRecipients({
        authorId: userId,
        workspaceId: access.workspaceId,
        channelId,
        messageId: message.id,
        content: input.temporary
          ? input.temporary.kind === "view_once"
            ? "View-once attachment"
            : "Temporary media"
          : redactSpoilers(content) ||
            (attachmentIds.length > 0 ? `Sent ${attachmentIds.length} attachment(s)` : ""),
        mentionedUserIds,
        replyToAuthorId,
        parentId: input.parentId ?? null,
      }),
    )
    .catch(() => undefined);

  return dto;
}

export async function updateMessage(
  userId: string,
  messageId: string,
  input: UpdateMessageInput,
): Promise<MessageDTO> {
  const existing = await prisma.message.findFirst({
    where: { id: messageId, deletedAt: null },
    select: {
      id: true,
      authorId: true,
      channelId: true,
      type: true,
      deletedAt: true,
      createdAt: true,
      encryptedContent: true,
      contentIv: true,
      contentAuthTag: true,
      encryptionKeyVersion: true,
      version: true,
    },
  });
  if (!existing) {
    throw new NotFoundError("Message not found");
  }

  const access = await requireChannelAccess(userId, existing.channelId);
  await assertCanEditChannelMessage(userId, existing);
  if (existing.version !== input.expectedVersion) {
    throw new ConflictError("Message was edited on another device", {
      code: "STALE_WRITE",
      currentVersion: existing.version,
    });
  }

  const { updated, syncEventId } = await prisma.$transaction(async (tx) => {
    await createRevisionFromChannelMessage(existing, userId, tx);
    const changed = await tx.message.updateMany({
      where: { id: messageId, version: input.expectedVersion, deletedAt: null },
      data: {
        ...toEncryptedMessageFields(input.content),
        editedAt: new Date(),
        version: { increment: 1 },
      },
    });
    if (changed.count !== 1) {
      throw new ConflictError("Message was edited on another device", {
        code: "STALE_WRITE",
      });
    }
    const updated = await tx.message.findUniqueOrThrow({
      where: { id: messageId },
      select: mentionMessageSelect,
    });
    const event = await appendSyncEvent(tx, {
      scopeKind: "workspace",
      scopeId: access.workspaceId,
      workspaceId: access.workspaceId,
      type: "message.updated",
      entityType: "message",
      entityId: messageId,
      entityVersion: updated.version,
      actorId: userId,
      payload: { channelId: existing.channelId },
    });
    return { updated, syncEventId: event.id };
  });

  const [accessibleChannelIds, memberDisplayNames] = await Promise.all([
    getAccessibleChannelIds(userId, access.workspaceId),
    getMemberDisplayNames(access.workspaceId),
  ]);

  const dto = toMessageDTO(updated, {
    accessibleChannelIds,
    memberDisplayNames,
    currentUserId: userId,
  });
  await dispatchSyncEvent(syncEventId);
  return dto;
}

export async function deleteMessage(userId: string, messageId: string): Promise<void> {
  const existing = await prisma.message.findFirst({
    where: { id: messageId, deletedAt: null },
    select: { id: true, authorId: true, channelId: true, parentId: true },
  });
  if (!existing) {
    throw new NotFoundError("Message not found");
  }

  const access = await requireChannelAccess(userId, existing.channelId);

  const isAuthor = existing.authorId === userId;
  if (!isAuthor) {
    await requireWorkspacePermission(
      userId,
      access.workspaceId,
      WORKSPACE_PERMISSIONS.MANAGE_MESSAGES,
    );
  }

  const syncEventId = await prisma.$transaction(async (tx) => {
    await tx.message.update({
      where: { id: messageId },
      data: { deletedAt: new Date() },
    });
    if (existing.parentId) {
      const root = await tx.message.findFirst({
        where: { id: existing.parentId, deletedAt: null },
        select: { threadReplyCount: true },
      });
      if (root && root.threadReplyCount > 0) {
        await tx.message.update({
          where: { id: existing.parentId },
          data: { threadReplyCount: { decrement: 1 } },
        });
      }
    }
    const event = await appendSyncEvent(tx, {
      scopeKind: "workspace",
      scopeId: access.workspaceId,
      workspaceId: access.workspaceId,
      type: "message.deleted",
      entityType: "message",
      entityId: messageId,
      actorId: userId,
      payload: { channelId: existing.channelId, parentId: existing.parentId },
    });
    return event.id;
  });
  await dispatchSyncEvent(syncEventId);

  return;
}
