import { roleAtLeast, type ChannelDTO, type CreateChannelInput } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { toChannelDTO } from "../../lib/mappers.js";
import { ConflictError } from "../../lib/errors.js";
import {
  requireChannelAccess,
  requireWorkspaceMembership,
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
