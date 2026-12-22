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
import { hideListeningFromOthers, republishListening } from "./listening.service.js";

function toPresenceDTO(input: {
  manualStatus: ManualPresenceStatus;
  activityState: ActivityState;
  isConnected: boolean;
  updatedAt: Date | null;
  revision: number;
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
    revision: input.revision,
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
    revision: dto.revision,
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
  const revision = await redisPresence.getPresenceRevision(userId);
  return toPresenceDTO({
    manualStatus,
    activityState,
    isConnected,
    updatedAt: user?.presenceStatusUpdatedAt ?? null,
    revision,
  });
}

/**
 * If this API process still owns a live socket for the user but Redis lost the lease
 * (TTL expiry under renderer throttle, Redis restart), recreate it before status work.
 */
async function repairOwnedSessionsForUser(
  userId: string,
  preferredSessionId?: string,
): Promise<boolean> {
  const owned = redisPresence.listOwnedSessions().filter((session) => session.userId === userId);
  if (owned.length === 0 && preferredSessionId) {
    await redisPresence.registerSession(userId, preferredSessionId);
    return true;
  }
  let repaired = false;
  for (const session of owned) {
    const result = await redisPresence.renewSession(session.userId, session.sessionId);
    if (result.repaired) repaired = true;
  }
  return repaired;
}

export async function getUserPresence(userId: string): Promise<UserPresenceDTO> {
  return buildPresence(userId);
}

export async function updateUserPresence(
  userId: string,
  status: ManualPresenceStatus,
  sessionId?: string,
): Promise<UserPresenceDTO> {
  await repairOwnedSessionsForUser(userId, sessionId);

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
  const revision = await redisPresence.nextPresenceRevision(userId);
  const dto = toPresenceDTO({
    manualStatus,
    activityState,
    isConnected,
    updatedAt: updated.presenceStatusUpdatedAt,
    revision,
  });
  await emitUserPresence(userId, dto);
  if (manualStatus === "invisible") await hideListeningFromOthers(userId);
  else await republishListening(userId);
  return dto;
}

export async function updateActivityState(
  userId: string,
  activityState: ActivityState,
  sessionId?: string,
): Promise<UserPresenceDTO | null> {
  if (activityState !== "active" && activityState !== "idle") {
    return null;
  }

  if (sessionId) {
    await redisPresence.setSessionActivity(userId, sessionId, activityState);
  } else {
    const connected = await redisPresence.isConnected(userId);
    if (!connected) {
      await repairOwnedSessionsForUser(userId);
    }
    if (!(await redisPresence.isConnected(userId))) return null;
    await redisPresence.setActivityState(userId, activityState);
  }

  const dto = await buildPresence(userId);
  const revision = await redisPresence.nextPresenceRevision(userId);
  const next = { ...dto, revision };
  await emitUserPresence(userId, next);
  return next;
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
  // Every open connection counts (one may be away while another is in use).
  await redisPresence.aggregateActivityState(userId);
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
