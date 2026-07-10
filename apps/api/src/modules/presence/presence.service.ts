import type {
  DisplayPresenceStatus,
  UserPresenceDTO,
  UserPresenceStatus,
} from "@orrbit/shared";
import { resolveDisplayPresence } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import * as redisPresence from "../../websocket/presence.js";
import { emitPresenceUpdated } from "../../websocket/emitter.js";

function toUserPresenceStatus(value: string): UserPresenceStatus {
  if (
    value === "online" ||
    value === "idle" ||
    value === "do_not_disturb" ||
    value === "invisible"
  ) {
    return value;
  }
  return "online";
}

export async function getUserPresence(userId: string): Promise<UserPresenceDTO> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      presenceStatus: true,
      presenceStatusUpdatedAt: true,
      lastSeenAt: true,
    },
  });
  if (!user) {
    return {
      status: "online",
      displayStatus: "offline",
      isConnected: false,
      updatedAt: null,
    };
  }
  const isConnected = await redisPresence.isConnected(userId);
  const status = toUserPresenceStatus(user.presenceStatus);
  return {
    status,
    displayStatus: resolveDisplayPresence(status, isConnected),
    isConnected,
    updatedAt: user.presenceStatusUpdatedAt?.toISOString() ?? null,
  };
}

export async function updateUserPresence(
  userId: string,
  status: UserPresenceStatus,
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
  const selectedStatus = toUserPresenceStatus(updated.presenceStatus);
  const displayStatus = resolveDisplayPresence(selectedStatus, isConnected);
  if (isConnected) {
    await redisPresence.setDisplayStatus(userId, displayStatus);
  }
  const workspaceIds = await getWorkspaceIdsForUser(userId);
  emitPresenceUpdated({
    userId,
    presenceStatus: displayStatus,
    isConnected,
    lastSeenAt: null,
    workspaceIds,
  });
  return {
    status: selectedStatus,
    displayStatus,
    isConnected,
    updatedAt: updated.presenceStatusUpdatedAt?.toISOString() ?? null,
  };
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
  const status = toUserPresenceStatus(selectedStatus);
  return {
    presenceStatus: resolveDisplayPresence(status, isConnected),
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
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { presenceStatus: true },
  });
  const status = toUserPresenceStatus(user?.presenceStatus ?? "online");
  const displayStatus = resolveDisplayPresence(status, true);
  await redisPresence.setDisplayStatus(userId, displayStatus);
  return displayStatus;
}

export async function getWorkspaceIdsForUser(userId: string): Promise<string[]> {
  const memberships = await prisma.workspaceMember.findMany({
    where: { userId },
    select: { workspaceId: true },
  });
  return memberships.map((item: { workspaceId: string }) => item.workspaceId);
}
