import {
  type ChannelDTO,
  type ChannelPermissionOverrideInput,
  type CreateChannelInput,
  roleAtLeast,
  type UpdateChannelInput,
  WORKSPACE_PERMISSIONS,
} from "@orrbit/shared";
import { randomUUID } from "node:crypto";
import { AppError, ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { toChannelDTO } from "../../lib/mappers.js";
import {
  requireCanGrantPermissions,
  requireChannelAccess,
  requireChannelPermission,
  requireWorkspaceMembership,
  requireWorkspacePermission,
} from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { recordAuditEvent } from "../settings/audit.service.js";
import { appendSyncEvent, dispatchSyncEvent } from "../sync/sync.service.js";

export async function listChannels(userId: string, workspaceId: string): Promise<ChannelDTO[]> {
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
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });

  const visible = await Promise.all(
    channels.map(async (channel) => {
      if (channel.kind === "TEXT") return channel;
      try {
        await requireChannelPermission(
          userId,
          channel.id,
          WORKSPACE_PERMISSIONS.VIEW_VOICE_CHANNEL,
        );
        return channel;
      } catch (error) {
        if (!(error instanceof AppError) || ![403, 404].includes(error.statusCode)) throw error;
        return null;
      }
    }),
  );
  return visible.filter((channel) => channel !== null).map(toChannelDTO);
}

export async function createChannel(
  userId: string,
  workspaceId: string,
  input: CreateChannelInput,
): Promise<ChannelDTO> {
  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_CHANNELS);
  if (input.kind === "STAGE") {
    throw new ForbiddenError("Stage channels remain experimental and are not enabled");
  }

  const existing = await prisma.channel.findUnique({
    where: { workspaceId_name: { workspaceId, name: input.name } },
    select: { id: true, deletedAt: true },
  });
  if (existing && !existing.deletedAt) {
    throw new ConflictError("A channel with this name already exists");
  }
  await validateVoiceReferences(workspaceId, input.categoryId, input.textChannelId);

  const { channel, eventId } = await prisma.$transaction(async (tx) => {
    const channel = await tx.channel.create({
      data: {
        workspaceId,
        name: input.name,
        topic: input.topic ?? null,
        type: input.type,
        kind: input.kind,
        categoryId: input.categoryId ?? null,
        position: input.position,
        userLimit: input.kind === "TEXT" ? null : (input.userLimit ?? null),
        voiceBitrate: input.voiceBitrate,
        voiceRegion: input.kind === "TEXT" ? null : (input.voiceRegion ?? null),
        videoEnabled: input.videoEnabled,
        screenShareEnabled: input.screenShareEnabled,
        mediaRoomId: input.kind === "TEXT" ? null : randomUUID(),
        textChannelId: input.kind === "TEXT" ? null : (input.textChannelId ?? null),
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

export async function getChannel(userId: string, channelId: string): Promise<ChannelDTO> {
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
  if (input.categoryId !== undefined || input.textChannelId !== undefined) {
    await validateVoiceReferences(access.workspaceId, input.categoryId, input.textChannelId);
  }

  const current = await prisma.channel.findUniqueOrThrow({
    where: { id: channelId },
    select: { kind: true, mediaRoomId: true },
  });
  if (input.kind && input.kind !== current.kind) {
    throw new ConflictError("A channel kind cannot be changed after creation");
  }
  const nextKind = input.kind ?? current.kind;

  const { channel, eventId } = await prisma.$transaction(async (tx) => {
    const channel = await tx.channel.update({
      where: { id: channelId },
      data: {
        name: input.name,
        topic: input.topic,
        type: input.type,
        kind: input.kind,
        categoryId: input.categoryId,
        position: input.position,
        userLimit: nextKind === "TEXT" ? null : input.userLimit,
        voiceBitrate: input.voiceBitrate,
        voiceRegion: nextKind === "TEXT" ? null : input.voiceRegion,
        videoEnabled: input.videoEnabled,
        screenShareEnabled: input.screenShareEnabled,
        mediaRoomId: nextKind === "TEXT" ? null : current.mediaRoomId ? undefined : randomUUID(),
        textChannelId: nextKind === "TEXT" ? null : input.textChannelId,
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

async function validateVoiceReferences(
  workspaceId: string,
  categoryId: string | null | undefined,
  textChannelId: string | null | undefined,
): Promise<void> {
  if (categoryId) {
    const category = await prisma.channelCategory.findFirst({
      where: { id: categoryId, workspaceId },
      select: { id: true },
    });
    if (!category) throw new NotFoundError("Channel category not found");
  }
  if (textChannelId) {
    const textChannel = await prisma.channel.findFirst({
      where: { id: textChannelId, workspaceId, kind: "TEXT", deletedAt: null },
      select: { id: true },
    });
    if (!textChannel) throw new NotFoundError("Associated text channel not found");
  }
}

export async function deleteChannel(userId: string, channelId: string): Promise<void> {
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
  await requireWorkspacePermission(userId, access.workspaceId, WORKSPACE_PERMISSIONS.MANAGE_ROLES);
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
