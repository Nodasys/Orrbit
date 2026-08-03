import type {
  ActivityState,
  DisplayPresenceStatus,
  ManualPresenceStatus,
  UserPresenceDTO,
} from "@orrbit/shared";
import { computeEffectivePresence, normalizeManualPresence } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { emitPresenceUpdated } from "../../websocket/emitter.js";
import * as redisPresence from "../../websocket/presence.js";
import { listPresenceViewerIds } from "../dm/privacy.resolver.js";

function toPresenceDTO(input: {
  manualStatus: ManualPresenceStatus;
  activityState: ActivityState;
  isConnected: boolean;
  updatedAt: Date | null;
}): UserPresenceDTO {
  const effectiveStatus = computeEffectivePresence({
    manualStatus: input.manualStatus,
    activityState: input.activityState,
    isConnected: input.isConnected,
  });
  return {
    manualStatus: input.manualStatus,
    effectiveStatus,
    activityState: input.isConnected ? input.activityState : "disconnected",
    isConnected: input.isConnected,
    updatedAt: input.updatedAt?.toISOString() ?? null,
    status: input.manualStatus,
    displayStatus: effectiveStatus,
  };
}

async function emitUserPresence(userId: string, dto: UserPresenceDTO): Promise<void> {
  if (dto.isConnected) {
    await redisPresence.setDisplayStatus(userId, dto.effectiveStatus);
    await redisPresence.setActivityState(userId, dto.activityState);
  }
  emitPresenceUpdated({
    userId,
    presenceStatus: dto.effectiveStatus,
    isConnected: dto.isConnected,
    lastSeenAt: null,
    viewerIds: await listPresenceViewerIds(userId),
  });
}

async function buildPresence(userId: string): Promise<UserPresenceDTO> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      presenceStatus: true,
      presenceStatusUpdatedAt: true,
    },
  });
  const isConnected = await redisPresence.isConnected(userId);
  const manualStatus = normalizeManualPresence(user?.presenceStatus ?? "online");
  const activityState = isConnected ? await redisPresence.getActivityState(userId) : "disconnected";
  return toPresenceDTO({
    manualStatus,
    activityState,
    isConnected,
    updatedAt: user?.presenceStatusUpdatedAt ?? null,
  });
}

export async function getUserPresence(userId: string): Promise<UserPresenceDTO> {
  return buildPresence(userId);
}

export async function updateUserPresence(
  userId: string,
  status: ManualPresenceStatus,
): Promise<UserPresenceDTO> {
  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      presenceStatus: status,
      presenceStatusUpdatedAt: new Date(),
    },
    select: {
      presenceStatus: true,
      presenceStatusUpdatedAt: true,
    },
  });
  const isConnected = await redisPresence.isConnected(userId);
  const manualStatus = normalizeManualPresence(updated.presenceStatus);
  const activityState = isConnected ? await redisPresence.getActivityState(userId) : "disconnected";
  const dto = toPresenceDTO({
    manualStatus,
    activityState,
    isConnected,
    updatedAt: updated.presenceStatusUpdatedAt,
  });
  await emitUserPresence(userId, dto);
  return dto;
}

export async function updateActivityState(
  userId: string,
  activityState: ActivityState,
): Promise<UserPresenceDTO | null> {
  const isConnected = await redisPresence.isConnected(userId);
  if (!isConnected) return null;

  const current = await redisPresence.getActivityState(userId);
  if (current === activityState) {
    return buildPresence(userId);
  }

  await redisPresence.setActivityState(userId, activityState);
  const dto = await buildPresence(userId);
  await emitUserPresence(userId, dto);
  return dto;
}

export async function getMemberPresence(
  userId: string,
  selectedStatus: string,
  lastSeenAt: Date | null,
): Promise<{
  presenceStatus: DisplayPresenceStatus;
  isConnected: boolean;
  lastSeenAt: string | null;
}> {
  const isConnected = await redisPresence.isConnected(userId);
  const manualStatus = normalizeManualPresence(selectedStatus);
  const activityState = isConnected ? await redisPresence.getActivityState(userId) : "disconnected";
  return {
    presenceStatus: computeEffectivePresence({
      manualStatus,
      activityState,
      isConnected,
    }),
    isConnected,
    lastSeenAt: lastSeenAt?.toISOString() ?? null,
  };
}

export async function markUserLastSeen(userId: string): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { lastSeenAt: new Date() },
  });
}

export async function loadPresenceOnConnect(userId: string): Promise<DisplayPresenceStatus> {
  await redisPresence.setActivityState(userId, "active");
  const dto = await buildPresence(userId);
  await redisPresence.setDisplayStatus(userId, dto.effectiveStatus);
  return dto.effectiveStatus;
}

export async function getWorkspaceIdsForUser(userId: string): Promise<string[]> {
  const memberships = await prisma.workspaceMember.findMany({
    where: { userId },
    select: { workspaceId: true },
  });
  return memberships.map((item: { workspaceId: string }) => item.workspaceId);
}
