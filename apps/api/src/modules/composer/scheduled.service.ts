import type {
  CreateScheduledMessageInput,
  ListScheduledMessagesQuery,
  ScheduledMessageDTO,
  UpdateScheduledMessageInput,
} from "@orrbit/shared";
import { SOCKET_EVENTS } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { env } from "../../config/env.js";
import { requireChannelAccess } from "../../lib/permissions.js";
import { createMessage } from "../messages/message.service.js";
import { createDmMessage } from "../dm/message.service.js";
import { toMediaAttachmentDTO } from "../media/media-mapper.js";
import { emitToUser } from "../../websocket/emitter.js";

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function asNullableStringArray(value: unknown): Array<string | null> {
  if (!Array.isArray(value)) return [];
  return value.map((item) => (typeof item === "string" ? item : null));
}

function asBooleanArray(value: unknown): boolean[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => Boolean(item));
}

async function toDTO(row: {
  id: string;
  channelId: string | null;
  dmConversationId: string | null;
  content: string;
  parentId: string | null;
  replyToMessageId: string | null;
  quotedMessageIds: unknown;
  attachmentSpoilers: unknown;
  captions: unknown;
  temporaryKind: ScheduledMessageDTO["temporaryKind"];
  temporaryDurationSec: number | null;
  timezone: string | null;
  scheduledFor: Date;
  status: ScheduledMessageDTO["status"];
  failureReason: string | null;
  attempts: number;
  createdAt: Date;
  updatedAt: Date;
  sentAt: Date | null;
  attachments: Array<{
    sortOrder: number;
    caption: string | null;
    isSpoiler: boolean;
    mediaAttachment: Parameters<typeof toMediaAttachmentDTO>[0];
  }>;
}): Promise<ScheduledMessageDTO> {
  const sorted = [...row.attachments].sort((a, b) => a.sortOrder - b.sortOrder);
  return {
    id: row.id,
    channelId: row.channelId,
    dmConversationId: row.dmConversationId,
    content: row.content,
    parentId: row.parentId,
    replyToMessageId: row.replyToMessageId,
    quotedMessageIds: asStringArray(row.quotedMessageIds),
    attachmentIds: sorted.map((item) => item.mediaAttachment.id),
    attachments: sorted.map((item) => ({
      ...toMediaAttachmentDTO(item.mediaAttachment),
      sortOrder: item.sortOrder,
      caption: item.caption,
      isSpoiler: item.isSpoiler,
    })),
    captions: asNullableStringArray(row.captions),
    attachmentSpoilers: asBooleanArray(row.attachmentSpoilers),
    temporaryKind: row.temporaryKind,
    temporaryDurationSec: row.temporaryDurationSec,
    timezone: row.timezone,
    scheduledFor: row.scheduledFor.toISOString(),
    status: row.status,
    failureReason: row.failureReason,
    attempts: row.attempts,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    sentAt: row.sentAt?.toISOString() ?? null,
  };
}

function validateScheduleTime(scheduledFor: Date): void {
  const now = Date.now();
  if (scheduledFor.getTime() < now + 30_000) {
    throw new BadRequestError("Scheduled time must be at least 30 seconds in the future");
  }
  const maxMs = env.SCHEDULED_MESSAGE_MAX_DAYS_AHEAD * 86_400_000;
  if (scheduledFor.getTime() > now + maxMs) {
    throw new BadRequestError(
      `Cannot schedule more than ${env.SCHEDULED_MESSAGE_MAX_DAYS_AHEAD} days ahead`,
    );
  }
}

export async function createScheduledMessage(
  userId: string,
  input: CreateScheduledMessageInput,
): Promise<ScheduledMessageDTO> {
  if (!env.SCHEDULED_MESSAGES_ENABLED) {
    throw new BadRequestError("Scheduled messages are disabled");
  }

  const existing = await prisma.scheduledMessage.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    include: {
      attachments: { include: { mediaAttachment: true } },
    },
  });
  if (existing) {
    if (existing.authorId !== userId) throw new ForbiddenError("Idempotency key conflict");
    return toDTO(existing);
  }

  const scheduledFor = new Date(input.scheduledFor);
  validateScheduleTime(scheduledFor);

  const activeCount = await prisma.scheduledMessage.count({
    where: { authorId: userId, status: { in: ["scheduled", "preparing", "sending"] } },
  });
  if (activeCount >= env.SCHEDULED_MESSAGE_MAX_PER_USER) {
    throw new BadRequestError("Too many scheduled messages");
  }

  if (input.channelId) {
    await requireChannelAccess(userId, input.channelId);
  } else if (input.dmConversationId) {
    const member = await prisma.dmMember.findFirst({
      where: {
        conversationId: input.dmConversationId,
        userId,
        leftAt: null,
      },
    });
    if (!member) throw new ForbiddenError("Not a member of this conversation");
  } else {
    throw new BadRequestError("Missing destination");
  }

  const attachmentIds = input.attachmentIds ?? [];
  if (attachmentIds.length > 0) {
    const attachments = await prisma.mediaAttachment.findMany({
      where: {
        id: { in: attachmentIds },
        uploaderId: userId,
        deletedAt: null,
      },
    });
    if (attachments.length !== attachmentIds.length) {
      throw new BadRequestError("One or more attachments are invalid");
    }
  }

  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.scheduledMessage.create({
      data: {
        authorId: userId,
        channelId: input.channelId ?? null,
        dmConversationId: input.dmConversationId ?? null,
        content: input.content ?? "",
        parentId: input.parentId ?? null,
        replyToMessageId: input.replyToMessageId ?? null,
        quotedMessageIds: input.quotedMessageIds ?? [],
        mentionedUserIds: input.mentionedUserIds ?? [],
        mentionedChannelIds: input.mentionedChannelIds ?? [],
        attachmentSpoilers: input.attachmentSpoilers ?? [],
        captions: input.captions ?? [],
        clientMessageId: input.clientMessageId ?? null,
        temporaryKind: input.temporary?.kind ?? null,
        temporaryDurationSec: input.temporary?.durationSec ?? null,
        timezone: input.timezone ?? null,
        scheduledFor,
        status: "scheduled",
        idempotencyKey: input.idempotencyKey,
      },
    });

    for (let i = 0; i < attachmentIds.length; i++) {
      await tx.scheduledMessageAttachment.create({
        data: {
          scheduledMessageId: created.id,
          mediaAttachmentId: attachmentIds[i]!,
          sortOrder: i,
          caption: input.captions?.[i] ?? null,
          isSpoiler: input.attachmentSpoilers?.[i] ?? false,
        },
      });
      await tx.mediaAttachment.update({
        where: { id: attachmentIds[i]! },
        data: { referenceCount: { increment: 1 } },
      });
    }

    return tx.scheduledMessage.findUniqueOrThrow({
      where: { id: created.id },
      include: { attachments: { include: { mediaAttachment: true } } },
    });
  });

  const dto = await toDTO(row);
  emitToUser(userId, SOCKET_EVENTS.SCHEDULED_MESSAGE_UPDATED, { scheduled: dto });
  return dto;
}

export async function listScheduledMessages(
  userId: string,
  query: ListScheduledMessagesQuery,
): Promise<ScheduledMessageDTO[]> {
  const statusFilter =
    query.status === "all"
      ? undefined
      : query.status === "failed"
        ? (["failed"] as const)
        : (["scheduled", "preparing", "sending"] as const);

  const rows = await prisma.scheduledMessage.findMany({
    where: {
      authorId: userId,
      channelId: query.channelId,
      dmConversationId: query.dmConversationId,
      status: statusFilter ? { in: [...statusFilter] } : undefined,
    },
    include: { attachments: { include: { mediaAttachment: true } } },
    orderBy: { scheduledFor: "asc" },
    take: query.limit,
  });
  return Promise.all(rows.map((row) => toDTO(row)));
}

export async function updateScheduledMessage(
  userId: string,
  id: string,
  input: UpdateScheduledMessageInput,
): Promise<ScheduledMessageDTO> {
  const existing = await prisma.scheduledMessage.findUnique({
    where: { id },
    include: { attachments: true },
  });
  if (!existing) throw new NotFoundError("Scheduled message not found");
  if (existing.authorId !== userId) throw new ForbiddenError("Not your scheduled message");
  if (existing.status !== "scheduled") {
    throw new BadRequestError("Only scheduled messages can be edited");
  }

  let scheduledFor = existing.scheduledFor;
  if (input.scheduledFor) {
    scheduledFor = new Date(input.scheduledFor);
    validateScheduleTime(scheduledFor);
  }

  if (input.attachmentIds) {
    const attachments = await prisma.mediaAttachment.findMany({
      where: { id: { in: input.attachmentIds }, uploaderId: userId, deletedAt: null },
    });
    if (attachments.length !== input.attachmentIds.length) {
      throw new BadRequestError("One or more attachments are invalid");
    }
  }

  const row = await prisma.$transaction(async (tx) => {
    if (input.attachmentIds) {
      for (const link of existing.attachments) {
        await tx.mediaAttachment.update({
          where: { id: link.mediaAttachmentId },
          data: { referenceCount: { decrement: 1 } },
        });
      }
      await tx.scheduledMessageAttachment.deleteMany({ where: { scheduledMessageId: id } });
      for (let i = 0; i < input.attachmentIds.length; i++) {
        await tx.scheduledMessageAttachment.create({
          data: {
            scheduledMessageId: id,
            mediaAttachmentId: input.attachmentIds[i]!,
            sortOrder: i,
            caption: input.captions?.[i] ?? null,
            isSpoiler: input.attachmentSpoilers?.[i] ?? false,
          },
        });
        await tx.mediaAttachment.update({
          where: { id: input.attachmentIds[i]! },
          data: { referenceCount: { increment: 1 } },
        });
      }
    }

    return tx.scheduledMessage.update({
      where: { id },
      data: {
        content: input.content ?? undefined,
        scheduledFor,
        timezone: input.timezone === undefined ? undefined : input.timezone,
        replyToMessageId:
          input.replyToMessageId === undefined ? undefined : input.replyToMessageId,
        quotedMessageIds: input.quotedMessageIds ?? undefined,
        captions: input.captions ?? undefined,
        attachmentSpoilers: input.attachmentSpoilers ?? undefined,
        temporaryKind:
          input.temporary === undefined
            ? undefined
            : input.temporary === null
              ? null
              : input.temporary.kind,
        temporaryDurationSec:
          input.temporary === undefined
            ? undefined
            : input.temporary === null
              ? null
              : (input.temporary.durationSec ?? null),
      },
      include: { attachments: { include: { mediaAttachment: true } } },
    });
  });

  const dto = await toDTO(row);
  emitToUser(userId, SOCKET_EVENTS.SCHEDULED_MESSAGE_UPDATED, { scheduled: dto });
  return dto;
}

export async function cancelScheduledMessage(
  userId: string,
  id: string,
): Promise<ScheduledMessageDTO> {
  const existing = await prisma.scheduledMessage.findUnique({
    where: { id },
    include: { attachments: { include: { mediaAttachment: true } } },
  });
  if (!existing) throw new NotFoundError("Scheduled message not found");
  if (existing.authorId !== userId) throw new ForbiddenError("Not your scheduled message");
  if (!["scheduled", "failed"].includes(existing.status)) {
    throw new BadRequestError("Cannot cancel this scheduled message");
  }

  const row = await prisma.scheduledMessage.update({
    where: { id },
    data: { status: "cancelled", cancelledAt: new Date() },
    include: { attachments: { include: { mediaAttachment: true } } },
  });
  const dto = await toDTO(row);
  emitToUser(userId, SOCKET_EVENTS.SCHEDULED_MESSAGE_UPDATED, { scheduled: dto });
  return dto;
}

export async function sendScheduledMessageNow(
  userId: string,
  id: string,
): Promise<ScheduledMessageDTO> {
  const existing = await prisma.scheduledMessage.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Scheduled message not found");
  if (existing.authorId !== userId) throw new ForbiddenError("Not your scheduled message");
  if (!["scheduled", "failed"].includes(existing.status)) {
    throw new BadRequestError("Cannot send this scheduled message now");
  }
  await prisma.scheduledMessage.update({
    where: { id },
    data: { scheduledFor: new Date(), status: "scheduled" },
  });
  return deliverScheduledMessage(id);
}

/** Claim and deliver due scheduled messages. Idempotent via status transitions. */
export async function processDueScheduledMessages(limit = 20): Promise<number> {
  if (!env.SCHEDULED_MESSAGES_ENABLED) return 0;
  const now = new Date();
  const due = await prisma.scheduledMessage.findMany({
    where: { status: "scheduled", scheduledFor: { lte: now } },
    orderBy: { scheduledFor: "asc" },
    take: limit,
    select: { id: true },
  });

  let delivered = 0;
  for (const item of due) {
    try {
      await deliverScheduledMessage(item.id);
      delivered += 1;
    } catch (err) {
      console.error(
        "[scheduled] delivery failed",
        item.id,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return delivered;
}

export async function deliverScheduledMessage(id: string): Promise<ScheduledMessageDTO> {
  const claimed = await prisma.scheduledMessage.updateMany({
    where: { id, status: { in: ["scheduled", "failed"] } },
    data: { status: "preparing", attempts: { increment: 1 } },
  });
  if (claimed.count === 0) {
    const current = await prisma.scheduledMessage.findUnique({
      where: { id },
      include: { attachments: { include: { mediaAttachment: true } } },
    });
    if (!current) throw new NotFoundError("Scheduled message not found");
    return toDTO(current);
  }

  const row = await prisma.scheduledMessage.findUniqueOrThrow({
    where: { id },
    include: { attachments: { include: { mediaAttachment: true }, orderBy: { sortOrder: "asc" } } },
  });

  try {
    // Revalidate access at execution time.
    if (row.channelId) {
      await requireChannelAccess(row.authorId, row.channelId);
    } else if (row.dmConversationId) {
      const member = await prisma.dmMember.findFirst({
        where: { conversationId: row.dmConversationId, userId: row.authorId, leftAt: null },
      });
      if (!member) throw new ForbiddenError("Lost access to conversation");
    }

    for (const link of row.attachments) {
      if (link.mediaAttachment.deletedAt || link.mediaAttachment.status === "expired") {
        throw new BadRequestError("Attachment expired before scheduled send");
      }
    }

    await prisma.scheduledMessage.update({
      where: { id },
      data: { status: "sending" },
    });

    const attachmentIds = row.attachments.map((a) => a.mediaAttachmentId);
    const spoilers = row.attachments.map((a) => a.isSpoiler);
    const captions = row.attachments.map((a) => a.caption);
    const temporary =
      row.temporaryKind != null
        ? {
            kind: row.temporaryKind,
            durationSec: row.temporaryDurationSec ?? undefined,
          }
        : undefined;

    let deliveredMessageId: string | null = null;
    let deliveredDmMessageId: string | null = null;

    if (row.channelId) {
      const message = await createMessage(row.authorId, row.channelId, {
        content: row.content,
        parentId: row.parentId,
        replyToMessageId: row.replyToMessageId,
        quotedMessageIds: asStringArray(row.quotedMessageIds),
        mentionedUserIds: asStringArray(row.mentionedUserIds),
        mentionedChannelIds: asStringArray(row.mentionedChannelIds),
        clientMessageId: row.clientMessageId ?? `sched-${row.id}`,
        attachmentIds,
        captions,
        attachmentSpoilers: spoilers,
        temporary,
      });
      deliveredMessageId = message.id;
    } else if (row.dmConversationId) {
      const message = await createDmMessage(row.authorId, row.dmConversationId, {
        content: row.content,
        parentId: row.parentId,
        replyToMessageId: row.replyToMessageId,
        quotedMessageIds: asStringArray(row.quotedMessageIds),
        clientMessageId: row.clientMessageId ?? `sched-${row.id}`,
        attachmentIds,
        captions,
        attachmentSpoilers: spoilers,
        temporary,
      });
      deliveredDmMessageId = message.id;
    }

    const updated = await prisma.scheduledMessage.update({
      where: { id },
      data: {
        status: "sent",
        sentAt: new Date(),
        deliveredMessageId,
        deliveredDmMessageId,
        failureReason: null,
      },
      include: { attachments: { include: { mediaAttachment: true } } },
    });

    const dto = await toDTO(updated);
    emitToUser(row.authorId, SOCKET_EVENTS.SCHEDULED_MESSAGE_SENT, { scheduled: dto });
    return dto;
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Delivery failed";
    const failed = await prisma.scheduledMessage.update({
      where: { id },
      data: {
        status: row.attempts + 1 >= row.maxAttempts ? "failed" : "scheduled",
        failureReason: reason,
        scheduledFor:
          row.attempts + 1 >= row.maxAttempts
            ? row.scheduledFor
            : new Date(Date.now() + Math.min(300_000, 15_000 * 2 ** row.attempts)),
      },
      include: { attachments: { include: { mediaAttachment: true } } },
    });
    const dto = await toDTO(failed);
    emitToUser(row.authorId, SOCKET_EVENTS.SCHEDULED_MESSAGE_FAILED, { scheduled: dto });
    throw err;
  }
}
