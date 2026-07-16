import { DM_LIMITS, type DmRequestDTO } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { toDmUserSummary } from "./dm-mapper.js";
import { previewFromEncrypted } from "./dm-mapper.js";
import {
  emitDmConversationUpdated,
  emitDmRequestAccepted,
  emitDmRequestDeclined,
} from "./dm-emitter.js";
import { getConversation } from "./conversation.service.js";
import { blockUser } from "./block.service.js";

export async function listMessageRequests(userId: string): Promise<DmRequestDTO[]> {
  const rows = await prisma.dmMessageRequest.findMany({
    where: { toUserId: userId, status: "PENDING" },
    orderBy: { createdAt: "desc" },
    include: {
      fromUser: {
        select: {
          id: true,
          username: true,
          displayName: true,
          avatarUrl: true,
          customStatus: true,
          presenceStatus: true,
        },
      },
      conversation: {
        include: {
          messages: {
            orderBy: { sequence: "desc" },
            take: 1,
          },
        },
      },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    conversationId: row.conversationId,
    fromUser: toDmUserSummary(row.fromUser),
    status: row.status,
    preview: row.conversation.messages[0]
      ? previewFromEncrypted(row.conversation.messages[0])
      : null,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function acceptMessageRequest(
  userId: string,
  requestId: string,
): Promise<DmRequestDTO> {
  const request = await prisma.dmMessageRequest.findUnique({
    where: { id: requestId },
    include: {
      fromUser: {
        select: {
          id: true,
          username: true,
          displayName: true,
          avatarUrl: true,
          customStatus: true,
          presenceStatus: true,
        },
      },
    },
  });
  if (!request || request.toUserId !== userId) {
    throw new NotFoundError("Message request not found");
  }
  if (request.status !== "PENDING") {
    throw new ForbiddenError("Request is no longer pending");
  }

  const now = new Date();
  await prisma.$transaction([
    prisma.dmMessageRequest.update({
      where: { id: requestId },
      data: { status: "ACCEPTED", acceptedAt: now },
    }),
    prisma.dmMember.update({
      where: {
        conversationId_userId: {
          conversationId: request.conversationId,
          userId,
        },
      },
      data: { acceptedAt: now },
    }),
  ]);

  const dto: DmRequestDTO = {
    id: request.id,
    conversationId: request.conversationId,
    fromUser: toDmUserSummary(request.fromUser),
    status: "ACCEPTED",
    preview: null,
    createdAt: request.createdAt.toISOString(),
  };

  emitDmRequestAccepted([userId, request.fromUserId], dto);
  const detail = await getConversation(userId, request.conversationId);
  emitDmConversationUpdated(userId, detail);
  emitDmConversationUpdated(request.fromUserId, detail);
  return dto;
}

export async function declineMessageRequest(
  userId: string,
  requestId: string,
): Promise<void> {
  const request = await prisma.dmMessageRequest.findUnique({ where: { id: requestId } });
  if (!request || request.toUserId !== userId) {
    throw new NotFoundError("Message request not found");
  }

  const cooldownUntil = new Date(
    Date.now() + DM_LIMITS.REQUEST_COOLDOWN_HOURS * 60 * 60 * 1000,
  );

  await prisma.dmMessageRequest.update({
    where: { id: requestId },
    data: { status: "DECLINED", cooldownUntil },
  });

  emitDmRequestDeclined([userId, request.fromUserId], {
    id: request.id,
    conversationId: request.conversationId,
    fromUser: {
      id: request.fromUserId,
      username: "",
      displayName: null,
      avatarUrl: null,
      customStatus: null,
      presenceStatus: null,
      nickname: null,
    },
    status: "DECLINED",
    preview: null,
    createdAt: request.createdAt.toISOString(),
  });
}

export async function blockFromRequest(userId: string, requestId: string): Promise<void> {
  const request = await prisma.dmMessageRequest.findUnique({ where: { id: requestId } });
  if (!request || request.toUserId !== userId) {
    throw new NotFoundError("Message request not found");
  }
  await prisma.dmMessageRequest.update({
    where: { id: requestId },
    data: { status: "BLOCKED" },
  });
  await blockUser(userId, request.fromUserId);
}
