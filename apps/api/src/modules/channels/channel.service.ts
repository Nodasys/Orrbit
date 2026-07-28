import {
  roleAtLeast,
  WORKSPACE_PERMISSIONS,
  type ChannelDTO,
  type CreateChannelInput,
  type UpdateChannelInput,
  type ChannelPermissionOverrideInput,
} from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { toChannelDTO } from "../../lib/mappers.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import {
  requireChannelAccess,
  requireWorkspaceMembership,
  requireWorkspacePermission,
  requireCanGrantPermissions,
} from "../../lib/permissions.js";
import { appendSyncEvent, dispatchSyncEvent } from "../sync/sync.service.js";
import { recordAuditEvent } from "../settings/audit.service.js";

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
  await requireWorkspacePermission(
    userId,
    workspaceId,
    WORKSPACE_PERMISSIONS.MANAGE_CHANNELS,
  );

  const existing = await prisma.channel.findUnique({
    where: { workspaceId_name: { workspaceId, name: input.name } },
    select: { id: true, deletedAt: true },
  });
  if (existing && !existing.deletedAt) {
    throw new ConflictError("A channel with this name already exists");
  }

  const { channel, eventId } = await prisma.$transaction(async (tx) => {
    const channel = await tx.channel.create({
      data: {
        workspaceId,
        name: input.name,
        topic: input.topic ?? null,
        type: input.type,
        createdById: userId,
        members: { create: { userId } },
      },
    });
    const event = await appendSyncEvent(tx, {
      scopeKind: "workspace",
      scopeId: workspaceId,
      workspaceId,
      type: "channel.created",
      entityType: "channel",
      entityId: channel.id,
      actorId: userId,
      payload: {},
    });
    return { channel, eventId: event.id };
  });
  await dispatchSyncEvent(eventId);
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
  await requireWorkspacePermission(
    userId,
    access.workspaceId,
    WORKSPACE_PERMISSIONS.MANAGE_CHANNELS,
  );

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

  const { channel, eventId } = await prisma.$transaction(async (tx) => {
    const channel = await tx.channel.update({
      where: { id: channelId },
      data: {
        name: input.name,
        topic: input.topic,
        type: input.type,
      },
    });
    const event = await appendSyncEvent(tx, {
      scopeKind: "workspace",
      scopeId: access.workspaceId,
      workspaceId: access.workspaceId,
      type: "channel.updated",
      entityType: "channel",
      entityId: channelId,
      actorId: userId,
      payload: {},
    });
    return { channel, eventId: event.id };
  });
  await dispatchSyncEvent(eventId);
  return toChannelDTO(channel);
}

export async function deleteChannel(
  userId: string,
  channelId: string,
): Promise<void> {
  const access = await requireChannelAccess(userId, channelId);
  await requireWorkspacePermission(
    userId,
    access.workspaceId,
    WORKSPACE_PERMISSIONS.MANAGE_CHANNELS,
  );

  const channel = await prisma.channel.findUniqueOrThrow({
    where: { id: channelId },
    select: { name: true, deletedAt: true },
  });
  if (channel.deletedAt) throw new NotFoundError("Channel not found");
  if (channel.name === "general") {
    throw new ForbiddenError("The default general channel cannot be deleted");
  }

  const eventId = await prisma.$transaction(async (tx) => {
    await tx.channel.update({
      where: { id: channelId },
      data: { deletedAt: new Date() },
    });
    return (
      await appendSyncEvent(tx, {
        scopeKind: "workspace",
        scopeId: access.workspaceId,
        workspaceId: access.workspaceId,
        type: "channel.deleted",
        entityType: "channel",
        entityId: channelId,
        actorId: userId,
        payload: {},
      })
    ).id;
  });
  await dispatchSyncEvent(eventId);
}

export async function setChannelPermissionOverride(
  userId: string,
  channelId: string,
  input: ChannelPermissionOverrideInput,
) {
  const access = await requireChannelAccess(userId, channelId);
  await requireWorkspacePermission(
    userId,
    access.workspaceId,
    WORKSPACE_PERMISSIONS.MANAGE_ROLES,
  );
  await requireCanGrantPermissions(userId, access.workspaceId, input.permissions);
  const subjectExists =
    input.subjectType === "member"
      ? await prisma.workspaceMember.count({
          where: { id: input.subjectId, workspaceId: access.workspaceId },
        })
      : await prisma.workspaceRoleDefinition.count({
          where: { id: input.subjectId, workspaceId: access.workspaceId },
        });
  if (!subjectExists) throw new NotFoundError("Permission subject not found");
  const { override, eventId } = await prisma.$transaction(async (tx) => {
    const override = await tx.channelPermissionOverride.upsert({
      where: {
        channelId_subjectType_subjectId: {
          channelId,
          subjectType: input.subjectType,
          subjectId: input.subjectId,
        },
      },
      create: { channelId, ...input },
      update: { permissions: input.permissions },
    });
    await tx.workspace.update({
      where: { id: access.workspaceId },
      data: { permissionVersion: { increment: 1 } },
    });
    const event = await appendSyncEvent(tx, {
      scopeKind: "workspace",
      scopeId: access.workspaceId,
      workspaceId: access.workspaceId,
      type: "channel.permissions.updated",
      entityType: "channel",
      entityId: channelId,
      actorId: userId,
      payload: { subjectType: input.subjectType, subjectId: input.subjectId },
    });
    return { override, eventId: event.id };
  });
  await dispatchSyncEvent(eventId);
  await recordAuditEvent({
    actorId: userId,
    workspaceId: access.workspaceId,
    action: "channel.permissions_updated",
    targetType: "channel",
    targetId: channelId,
    metadata: { subjectType: input.subjectType, subjectId: input.subjectId },
  });
  return override;
}
