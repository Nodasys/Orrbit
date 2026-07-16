import { DM_LIMITS, type UpdateGroupConversationInput } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { assertNotBlocked, requireActiveDmMember } from "./dm-access.js";
import { createSystemMessage } from "./message.service.js";
import {
  emitDmConversationUpdated,
  emitDmGroupMemberAdded,
  emitDmGroupMemberRemoved,
  emitDmGroupUpdated,
} from "./dm-emitter.js";
import { getConversation } from "./conversation.service.js";

async function requireOwner(userId: string, conversationId: string) {
  const member = await requireActiveDmMember(userId, conversationId);
  const conversation = await prisma.dmConversation.findUnique({
    where: { id: conversationId },
  });
  if (!conversation || conversation.type !== "GROUP") {
    throw new NotFoundError("Group not found");
  }
  if (member.role !== "OWNER" && conversation.ownerId !== userId) {
    throw new ForbiddenError("Only the group owner can perform this action");
  }
  return { member, conversation };
}

export async function updateGroup(
  userId: string,
  conversationId: string,
  input: UpdateGroupConversationInput,
) {
  await requireOwner(userId, conversationId);
  const updated = await prisma.dmConversation.update({
    where: { id: conversationId },
    data: {
      name: input.name,
      historyVisibility: input.historyVisibility,
    },
  });
  if (input.name) {
    await createSystemMessage(
      conversationId,
      "group_renamed",
      `Group renamed to ${input.name}`,
      userId,
    );
  }
  emitDmGroupUpdated(conversationId, { conversationId, name: updated.name });
  return getConversation(userId, conversationId);
}

export async function addGroupMember(
  userId: string,
  conversationId: string,
  memberId: string,
) {
  await requireOwner(userId, conversationId);
  await assertNotBlocked(userId, memberId);

  const count = await prisma.dmMember.count({
    where: { conversationId, leftAt: null },
  });
  if (count >= DM_LIMITS.GROUP_MAX_MEMBERS) {
    throw new BadRequestError("Group is full");
  }

  const conversation = await prisma.dmConversation.findUniqueOrThrow({
    where: { id: conversationId },
  });
  const now = new Date();

  const existing = await prisma.dmMember.findUnique({
    where: { conversationId_userId: { conversationId, userId: memberId } },
  });
  if (existing && !existing.leftAt) {
    throw new BadRequestError("User is already a member");
  }

  if (existing) {
    await prisma.dmMember.update({
      where: { id: existing.id },
      data: {
        leftAt: null,
        joinedAt: now,
        acceptedAt: now,
        historyCutoffAt:
          conversation.historyVisibility === "FROM_JOIN" ? now : null,
        role: "MEMBER",
      },
    });
  } else {
    await prisma.dmMember.create({
      data: {
        conversationId,
        userId: memberId,
        role: "MEMBER",
        acceptedAt: now,
        historyCutoffAt:
          conversation.historyVisibility === "FROM_JOIN" ? now : null,
      },
    });
  }

  await createSystemMessage(conversationId, "user_added", "A member was added", userId);
  emitDmGroupMemberAdded(conversationId, { conversationId, userId: memberId });
  return getConversation(userId, conversationId);
}

export async function removeGroupMember(
  userId: string,
  conversationId: string,
  memberId: string,
) {
  const { conversation } = await requireOwner(userId, conversationId);
  if (memberId === conversation.ownerId) {
    throw new BadRequestError("Cannot remove the owner");
  }
  await prisma.dmMember.update({
    where: { conversationId_userId: { conversationId, userId: memberId } },
    data: { leftAt: new Date() },
  });
  await createSystemMessage(conversationId, "user_removed", "A member was removed", userId);
  emitDmGroupMemberRemoved(conversationId, { conversationId, userId: memberId });
  return getConversation(userId, conversationId);
}

export async function leaveGroup(userId: string, conversationId: string) {
  const member = await requireActiveDmMember(userId, conversationId);
  const conversation = await prisma.dmConversation.findUnique({
    where: { id: conversationId },
  });
  if (!conversation || conversation.type !== "GROUP") {
    throw new NotFoundError("Group not found");
  }
  if (conversation.ownerId === userId || member.role === "OWNER") {
    throw new ForbiddenError("Transfer ownership before leaving the group");
  }
  await prisma.dmMember.update({
    where: { id: member.id },
    data: { leftAt: new Date() },
  });
  await createSystemMessage(conversationId, "user_left", "A member left", userId);
  emitDmGroupMemberRemoved(conversationId, { conversationId, userId });
}

export async function transferOwnership(
  userId: string,
  conversationId: string,
  newOwnerId: string,
) {
  await requireOwner(userId, conversationId);
  const target = await requireActiveDmMember(newOwnerId, conversationId);

  await prisma.$transaction([
    prisma.dmConversation.update({
      where: { id: conversationId },
      data: { ownerId: newOwnerId },
    }),
    prisma.dmMember.update({
      where: { conversationId_userId: { conversationId, userId } },
      data: { role: "MEMBER" },
    }),
    prisma.dmMember.update({
      where: { id: target.id },
      data: { role: "OWNER" },
    }),
  ]);

  await createSystemMessage(
    conversationId,
    "ownership_transferred",
    "Group ownership was transferred",
    userId,
  );
  emitDmGroupUpdated(conversationId, { conversationId, ownerId: newOwnerId });
  const detail = await getConversation(userId, conversationId);
  emitDmConversationUpdated(userId, detail);
  return detail;
}
