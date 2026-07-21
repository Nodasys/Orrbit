import type { DmPrivacyAudience, DmPrivacySettings } from "@orrbit/shared";
import { dmPrivacySettingsSchema } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";

export function parseDmPrivacy(preferences: unknown): DmPrivacySettings {
  const doc =
    preferences && typeof preferences === "object"
      ? (preferences as Record<string, unknown>)
      : {};
  const privacy = (doc.privacy ?? doc.dmPrivacy ?? {}) as Record<string, unknown>;

  // Backward-compat: allowDirectMessages false → nobody
  const legacyAllow =
    typeof privacy.allowDirectMessages === "boolean" ? privacy.allowDirectMessages : true;

  const raw = {
    whoCanMessageRequest:
      privacy.whoCanMessageRequest ??
      (legacyAllow ? "shared_workspace" : "nobody"),
    whoCanSeeOnlineStatus:
      privacy.whoCanSeeOnlineStatus ??
      (privacy.showOnlineStatus === false ? "nobody" : "shared_workspace"),
    whoCanSeeLastActive: privacy.whoCanSeeLastActive ?? "contacts",
    whoCanSeeEmail: privacy.whoCanSeeEmail ?? "nobody",
    whoCanSeeJoinedAt: privacy.whoCanSeeJoinedAt ?? "shared_workspace",
    whoCanSeeBiography: privacy.whoCanSeeBiography ?? "shared_workspace",
    whoCanSeeLinks: privacy.whoCanSeeLinks ?? "shared_workspace",
    sendReadReceipts:
      typeof privacy.sendReadReceipts === "boolean"
        ? privacy.sendReadReceipts
        : privacy.readReceipts !== false,
    sendTypingIndicators:
      typeof privacy.sendTypingIndicators === "boolean"
        ? privacy.sendTypingIndicators
        : privacy.typingIndicators !== false,
    showSharedWorkspaces: privacy.showSharedWorkspaces !== false,
    allowContactRequests:
      typeof privacy.allowContactRequests === "boolean"
        ? privacy.allowContactRequests
        : privacy.allowFriendRequests !== false,
  };

  return dmPrivacySettingsSchema.parse(raw);
}

export async function loadDmPrivacy(userId: string): Promise<DmPrivacySettings> {
  const row = await prisma.userPreference.findUnique({
    where: { userId },
    select: { preferences: true },
  });
  return parseDmPrivacy(row?.preferences);
}

export async function areContacts(userA: string, userB: string): Promise<boolean> {
  const edge = await prisma.contactRelationship.findFirst({
    where: {
      OR: [
        { ownerId: userA, peerId: userB, status: "accepted" },
        { ownerId: userB, peerId: userA, status: "accepted" },
      ],
    },
    select: { id: true },
  });
  return Boolean(edge);
}

export async function shareWorkspace(userA: string, userB: string): Promise<boolean> {
  const shared = await prisma.workspaceMember.findFirst({
    where: {
      userId: userA,
      workspace: {
        members: { some: { userId: userB } },
      },
    },
    select: { id: true },
  });
  return Boolean(shared);
}

async function audienceAllows(
  audience: DmPrivacyAudience,
  viewerId: string,
  subjectId: string,
): Promise<boolean> {
  if (audience === "nobody") return false;
  if (audience === "everyone") return true;
  if (audience === "contacts") return areContacts(viewerId, subjectId);
  return shareWorkspace(viewerId, subjectId);
}

/** Can `fromUserId` open a normal (non-request) DM with `toUserId`? */
export async function canMessageDirectly(
  fromUserId: string,
  toUserId: string,
): Promise<{ allowed: boolean; requiresRequest: boolean }> {
  if (fromUserId === toUserId) {
    return { allowed: false, requiresRequest: false };
  }

  const block = await prisma.userBlock.findFirst({
    where: {
      OR: [
        { blockerId: fromUserId, blockedId: toUserId },
        { blockerId: toUserId, blockedId: fromUserId },
      ],
    },
    select: { id: true },
  });
  if (block) return { allowed: false, requiresRequest: false };

  const toPrivacy = await loadDmPrivacy(toUserId);
  const audience = toPrivacy.whoCanMessageRequest;

  if (audience === "nobody") {
    return { allowed: false, requiresRequest: false };
  }

  if (await areContacts(fromUserId, toUserId)) {
    return { allowed: true, requiresRequest: false };
  }

  const allowedByAudience = await audienceAllows(audience, fromUserId, toUserId);
  if (!allowedByAudience) {
    return { allowed: false, requiresRequest: false };
  }

  // Contacts-only means no open requests from non-contacts.
  if (audience === "contacts") {
    return { allowed: false, requiresRequest: false };
  }

  // Shared workspace / everyone: non-contacts create a message request.
  return { allowed: true, requiresRequest: true };
}

export async function canSeePresence(
  viewerId: string,
  subjectId: string,
): Promise<boolean> {
  if (viewerId === subjectId) return true;
  const privacy = await loadDmPrivacy(subjectId);
  return audienceAllows(privacy.whoCanSeeOnlineStatus, viewerId, subjectId);
}

/** Can `viewerId` see `subjectId`'s email address? */
export async function canSeeEmail(
  viewerId: string,
  subjectId: string,
): Promise<boolean> {
  if (viewerId === subjectId) return true;
  const privacy = await loadDmPrivacy(subjectId);
  return audienceAllows(privacy.whoCanSeeEmail, viewerId, subjectId);
}

/** Can `viewerId` see when `subjectId` joined a workspace? */
export async function canSeeJoinedAt(
  viewerId: string,
  subjectId: string,
): Promise<boolean> {
  if (viewerId === subjectId) return true;
  const privacy = await loadDmPrivacy(subjectId);
  return audienceAllows(privacy.whoCanSeeJoinedAt, viewerId, subjectId);
}

/** Can `viewerId` see `subjectId`'s last active time? */
export async function canSeeLastActive(
  viewerId: string,
  subjectId: string,
): Promise<boolean> {
  if (viewerId === subjectId) return true;
  const privacy = await loadDmPrivacy(subjectId);
  return audienceAllows(privacy.whoCanSeeLastActive, viewerId, subjectId);
}

export async function canSeeBiography(
  viewerId: string,
  subjectId: string,
): Promise<boolean> {
  if (viewerId === subjectId) return true;
  const privacy = await loadDmPrivacy(subjectId);
  return audienceAllows(privacy.whoCanSeeBiography, viewerId, subjectId);
}

export async function canSeeLinks(
  viewerId: string,
  subjectId: string,
): Promise<boolean> {
  if (viewerId === subjectId) return true;
  const privacy = await loadDmPrivacy(subjectId);
  return audienceAllows(privacy.whoCanSeeLinks, viewerId, subjectId);
}

export async function resolveVisibleEmail(
  viewerId: string,
  subjectId: string,
  email: string,
): Promise<string> {
  return (await canSeeEmail(viewerId, subjectId)) ? email : "";
}

export async function shouldSendTyping(userId: string): Promise<boolean> {
  const privacy = await loadDmPrivacy(userId);
  return privacy.sendTypingIndicators;
}

export async function shouldSendReadReceipts(userId: string): Promise<boolean> {
  const privacy = await loadDmPrivacy(userId);
  return privacy.sendReadReceipts;
}

/**
 * Mutual workspaces visible to the viewer.
 * Requires both users' `showSharedWorkspaces` preference (when either is not self).
 */
export async function listSharedWorkspaces(
  viewerId: string,
  subjectId: string,
): Promise<Array<{ id: string; name: string; iconUrl: string | null }>> {
  if (viewerId === subjectId) {
    const memberships = await prisma.workspaceMember.findMany({
      where: { userId: viewerId, workspace: { deletedAt: null } },
      select: { workspace: { select: { id: true, name: true, iconUrl: true } } },
      take: 50,
    });
    return memberships.map((m) => m.workspace);
  }

  const [viewerPrivacy, subjectPrivacy] = await Promise.all([
    loadDmPrivacy(viewerId),
    loadDmPrivacy(subjectId),
  ]);
  if (!viewerPrivacy.showSharedWorkspaces || !subjectPrivacy.showSharedWorkspaces) {
    return [];
  }

  const memberships = await prisma.workspaceMember.findMany({
    where: {
      userId: viewerId,
      workspace: {
        deletedAt: null,
        members: { some: { userId: subjectId } },
      },
    },
    select: { workspace: { select: { id: true, name: true, iconUrl: true } } },
    take: 20,
  });
  return memberships.map((m) => m.workspace);
}
