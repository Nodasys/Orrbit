import { prisma } from "../../lib/prisma.js";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { emitDmBlockUpdated, emitDmRelationshipUpdated } from "./dm-emitter.js";

export async function blockUser(blockerId: string, blockedId: string): Promise<void> {
  if (blockerId === blockedId) {
    throw new BadRequestError("Cannot block yourself");
  }
  const user = await prisma.user.findFirst({
    where: { id: blockedId, accountState: "active", deletedAt: null, disabledAt: null },
    select: { id: true },
  });
  if (!user) throw new NotFoundError("User not found");

  await prisma.$transaction([
    prisma.userBlock.upsert({
      where: { blockerId_blockedId: { blockerId, blockedId } },
      create: { blockerId, blockedId },
      update: {},
    }),
    prisma.dmMessageRequest.updateMany({
      where: {
        status: "PENDING",
        OR: [
          { fromUserId: blockedId, toUserId: blockerId },
          { fromUserId: blockerId, toUserId: blockedId },
        ],
      },
      data: { status: "BLOCKED" },
    }),
    prisma.contactRelationship.deleteMany({
      where: {
        OR: [
          { ownerId: blockerId, peerId: blockedId },
          { ownerId: blockedId, peerId: blockerId },
        ],
      },
    }),
    prisma.notification.deleteMany({
      where: {
        userId: blockerId,
        actorUserId: blockedId,
        type: { in: ["DIRECT_MESSAGE", "DM_MESSAGE_REQUEST", "DM_CONTACT_REQUEST"] },
        readAt: null,
      },
    }),
  ]);
  await recordSecurityAudit({
    userId: blockerId,
    action: "user.blocked",
    metadata: { targetUserId: blockedId },
  });

  emitDmBlockUpdated(blockerId, { peerId: blockedId, blocked: true });
  emitDmBlockUpdated(blockedId, { peerId: blockerId, blocked: true });
  emitDmRelationshipUpdated(blockerId, {
    peerId: blockedId,
    relationship: "blocked_by_me",
  });
  emitDmRelationshipUpdated(blockedId, { peerId: blockerId, relationship: "blocked_me" });
}

export async function unblockUser(blockerId: string, blockedId: string): Promise<void> {
  await prisma.userBlock.deleteMany({
    where: { blockerId, blockedId },
  });
  await recordSecurityAudit({
    userId: blockerId,
    action: "user.unblocked",
    metadata: { targetUserId: blockedId },
  });
  emitDmBlockUpdated(blockerId, { peerId: blockedId, blocked: false });
  emitDmRelationshipUpdated(blockerId, { peerId: blockedId, relationship: "none" });
  emitDmRelationshipUpdated(blockedId, { peerId: blockerId, relationship: "none" });
}

export async function listBlockedUsers(userId: string) {
  const rows = await prisma.userBlock.findMany({
    where: { blockerId: userId },
    include: {
      blocked: {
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
    orderBy: { createdAt: "desc" },
  });
  return rows.map((row) => ({
    userId: row.blockedId,
    user: {
      id: row.blocked.id,
      username: row.blocked.username,
      displayName: row.blocked.displayName,
      avatarUrl: row.blocked.avatarUrl,
      customStatus: row.blocked.customStatus,
      presenceStatus: row.blocked.presenceStatus,
      nickname: null,
    },
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function listBlockedUserIds(userId: string): Promise<string[]> {
  const rows = await prisma.userBlock.findMany({
    where: {
      OR: [{ blockerId: userId }, { blockedId: userId }],
    },
    select: { blockerId: true, blockedId: true },
  });
  return [
    ...new Set(
      rows.map((r) => (r.blockerId === userId ? r.blockedId : r.blockerId)),
    ),
  ];
}
