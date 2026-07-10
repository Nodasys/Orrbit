import { roleAtLeast, type ChannelDTO, type CreateChannelInput, type UpdateChannelInput } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { toChannelDTO } from "../../lib/mappers.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import {
  requireChannelAccess,
  requireWorkspaceMembership,
  requireWorkspaceRole,
} from "../../lib/permissions.js";

export async function listChannels(
  userId: string,
  workspaceId: string,
): Promise<ChannelDTO[]> {
  const membership = await requireWorkspaceMembership(userId, workspaceId);
  const isElevated = roleAtLeast(membership.role, "admin");

  const channels = await prisma.channel.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      OR: [
        { type: "public" },
        // Private channels: visible to explicit members, or to admins/owners.
        isElevated ? { type: "private" } : { type: "private", members: { some: { userId } } },
      ],
    },
    orderBy: { createdAt: "asc" },
  });

  return channels.map(toChannelDTO);
}

export async function createChannel(
  userId: string,
  workspaceId: string,
  input: CreateChannelInput,
): Promise<ChannelDTO> {
  await requireWorkspaceMembership(userId, workspaceId);

  const existing = await prisma.channel.findUnique({
    where: { workspaceId_name: { workspaceId, name: input.name } },
    select: { id: true, deletedAt: true },
  });
  if (existing && !existing.deletedAt) {
    throw new ConflictError("A channel with this name already exists");
  }

  const channel = await prisma.channel.create({
    data: {
      workspaceId,
      name: input.name,
      topic: input.topic ?? null,
      type: input.type,
      createdById: userId,
      members: { create: { userId } },
    },
  });

  return toChannelDTO(channel);
}

export async function getChannel(
  userId: string,
  channelId: string,
): Promise<ChannelDTO> {
  await requireChannelAccess(userId, channelId);
  const channel = await prisma.channel.findUniqueOrThrow({ where: { id: channelId } });
  return toChannelDTO(channel);
}

export async function updateChannel(
  userId: string,
  channelId: string,
  input: UpdateChannelInput,
): Promise<ChannelDTO> {
  const access = await requireChannelAccess(userId, channelId);
  await requireWorkspaceRole(userId, access.workspaceId, "admin");

  if (input.name) {
    const existing = await prisma.channel.findFirst({
      where: {
        workspaceId: access.workspaceId,
        name: input.name,
        deletedAt: null,
        NOT: { id: channelId },
      },
      select: { id: true },
    });
    if (existing) throw new ConflictError("A channel with this name already exists");
  }

  const channel = await prisma.channel.update({
    where: { id: channelId },
    data: {
      name: input.name,
      topic: input.topic,
      type: input.type,
    },
  });
  return toChannelDTO(channel);
}

export async function deleteChannel(
  userId: string,
  channelId: string,
): Promise<void> {
  const access = await requireChannelAccess(userId, channelId);
  await requireWorkspaceRole(userId, access.workspaceId, "admin");

  const channel = await prisma.channel.findUniqueOrThrow({
    where: { id: channelId },
    select: { name: true, deletedAt: true },
  });
  if (channel.deletedAt) throw new NotFoundError("Channel not found");
  if (channel.name === "general") {
    throw new ForbiddenError("The default general channel cannot be deleted");
  }

  await prisma.channel.update({
    where: { id: channelId },
    data: { deletedAt: new Date() },
  });
}
