import {
  DM_LIMITS,
  type DmConversationDetailDTO,
  type UpdateGroupConversationInput,
} from "@orrbit/shared";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { getConversation } from "./conversation.service.js";
import { assertNotBlocked, requireActiveDmMember } from "./dm-access.js";
import {
  emitDmConversationCreated,
  emitDmConversationUpdated,
  emitDmGroupMemberAdded,
  emitDmGroupMemberRemoved,
  emitDmGroupUpdated,
} from "./dm-emitter.js";
import { createSystemMessage } from "./message.service.js";
import { canMessageDirectly } from "./privacy.resolver.js";

export async function requireOwner(userId: string, conversationId: string) {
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

async function userLabel(userId: string): Promise<string> {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: { displayName: true, username: true },
  });
  return user?.displayName?.trim() || user?.username || "Someone";
}

async function assertCanInvite(actorId: string, targetId: string): Promise<void> {
  await assertNotBlocked(actorId, targetId);
  const eligibility = await canMessageDirectly(actorId, targetId);
  if (!eligibility.allowed) {
    throw new ForbiddenError("This person cannot currently be added");
  }
}

async function broadcastConversation(conversationId: string): Promise<void> {
  const members = await prisma.dmMember.findMany({
    where: { conversationId, leftAt: null },
    select: { userId: true },
  });
  await Promise.all(
    members.map(async ({ userId }) => {
      const detail = await getConversation(userId, conversationId);
      emitDmConversationUpdated(userId, detail);
    }),
  );
}

export async function updateGroup(
  userId: string,
  conversationId: string,
  input: UpdateGroupConversationInput,
): Promise<DmConversationDetailDTO> {
  await requireOwner(userId, conversationId);
  const data: {
    name?: string | null;
    historyVisibility?: UpdateGroupConversationInput["historyVisibility"];
  } = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.historyVisibility !== undefined) data.historyVisibility = input.historyVisibility;

  const updated = await prisma.dmConversation.update({
    where: { id: conversationId },
    data,
  });

  if (input.name !== undefined) {
    const actor = await userLabel(userId);
    const body = input.name
      ? `${actor} renamed the group to “${input.name}”`
      : `${actor} cleared the group name`;
    await createSystemMessage(conversationId, "group_renamed", body, userId);
  }

  emitDmGroupUpdated(conversationId, {
    conversationId,
    name: updated.name,
    iconUrl: updated.iconUrl,
  });
  await broadcastConversation(conversationId);
  return getConversation(userId, conversationId);
}

export async function addGroupMember(
  userId: string,
  conversationId: string,
  memberId: string,
): Promise<DmConversationDetailDTO> {
  await requireOwner(userId, conversationId);
  await assertCanInvite(userId, memberId);

  const count = await prisma.dmMember.count({
    where: { conversationId, leftAt: null },
  });
  if (count >= DM_LIMITS.GROUP_MAX_MEMBERS) {
    throw new BadRequestError("The group has reached its member limit");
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
        historyCutoffAt: conversation.historyVisibility === "FROM_JOIN" ? now : null,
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
        historyCutoffAt: conversation.historyVisibility === "FROM_JOIN" ? now : null,
      },
    });
  }

  const [actor, target] = await Promise.all([userLabel(userId), userLabel(memberId)]);
  await createSystemMessage(conversationId, "user_added", `${actor} added ${target}`, userId);
  emitDmGroupMemberAdded(conversationId, { conversationId, userId: memberId });

  const forNewMember = await getConversation(memberId, conversationId);
  emitDmConversationCreated(memberId, forNewMember);
  await broadcastConversation(conversationId);
  return getConversation(userId, conversationId);
}

export async function removeGroupMember(
  userId: string,
  conversationId: string,
  memberId: string,
): Promise<DmConversationDetailDTO> {
  const { conversation } = await requireOwner(userId, conversationId);
  if (memberId === conversation.ownerId) {
    throw new BadRequestError("Cannot remove the owner");
  }
  await prisma.dmMember.update({
    where: { conversationId_userId: { conversationId, userId: memberId } },
    data: { leftAt: new Date() },
  });
  const [actor, target] = await Promise.all([userLabel(userId), userLabel(memberId)]);
  await createSystemMessage(conversationId, "user_removed", `${actor} removed ${target}`, userId);
  emitDmGroupMemberRemoved(conversationId, { conversationId, userId: memberId });
  await broadcastConversation(conversationId);
  return getConversation(userId, conversationId);
}

export async function leaveGroup(userId: string, conversationId: string): Promise<void> {
  const member = await requireActiveDmMember(userId, conversationId);
  const conversation = await prisma.dmConversation.findUnique({
    where: { id: conversationId },
  });
  if (!conversation || conversation.type !== "GROUP") {
    throw new NotFoundError("Group not found");
  }
  if (conversation.ownerId === userId || member.role === "OWNER") {
    throw new ForbiddenError("Choose a new group owner before leaving");
  }
  await prisma.dmMember.update({
    where: { id: member.id },
    data: { leftAt: new Date() },
  });
  const actor = await userLabel(userId);
  await createSystemMessage(conversationId, "user_left", `${actor} left the group`, userId);
  emitDmGroupMemberRemoved(conversationId, { conversationId, userId });
  await broadcastConversation(conversationId);
}

export async function transferOwnership(
  userId: string,
  conversationId: string,
  newOwnerId: string,
): Promise<DmConversationDetailDTO> {
  await requireOwner(userId, conversationId);
  if (newOwnerId === userId) {
    throw new BadRequestError("You already own this group");
  }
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

  const [actor, next] = await Promise.all([userLabel(userId), userLabel(newOwnerId)]);
  await createSystemMessage(
    conversationId,
    "ownership_transferred",
    `${actor} transferred ownership to ${next}`,
    userId,
  );
  emitDmGroupUpdated(conversationId, { conversationId, ownerId: newOwnerId });
  await broadcastConversation(conversationId);
  return getConversation(userId, conversationId);
}
