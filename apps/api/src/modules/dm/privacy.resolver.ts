import type { DmPrivacyAudience, DmPrivacySettings } from "@orrbit/shared";
import { directParticipantKey, dmPrivacySettingsSchema } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";

export function parseDmPrivacy(preferences: unknown): DmPrivacySettings {
  const doc =
    preferences && typeof preferences === "object" ? (preferences as Record<string, unknown>) : {};
  const privacy = (doc.privacy ?? doc.dmPrivacy ?? {}) as Record<string, unknown>;

  // Backward-compat: allowDirectMessages false → nobody
  const legacyAllow =
    typeof privacy.allowDirectMessages === "boolean" ? privacy.allowDirectMessages : true;

  const raw = {
    whoCanFindByUsername:
      privacy.whoCanFindByUsername ??
      (privacy.searchVisibility === "nobody"
        ? "nobody"
        : privacy.searchVisibility === "workspace"
          ? "shared_workspace"
          : "everyone"),
    whoCanFindByDisplayName:
      privacy.whoCanFindByDisplayName ??
      (privacy.searchVisibility === "nobody"
        ? "nobody"
        : privacy.searchVisibility === "everyone"
          ? "everyone"
          : "shared_workspace"),
    whoCanSendContactRequest:
      privacy.whoCanSendContactRequest ??
      (privacy.allowContactRequests === false || privacy.allowFriendRequests === false
        ? "nobody"
        : "everyone"),
    whoCanMessageRequest:
      privacy.whoCanMessageRequest ?? (legacyAllow ? "shared_workspace" : "nobody"),
    whoCanSeeOnlineStatus:
      privacy.whoCanSeeOnlineStatus ??
      (privacy.showOnlineStatus === false ? "nobody" : "shared_workspace"),
    whoCanSeeLastActive: privacy.whoCanSeeLastActive ?? "contacts",
    whoCanSeeEmail: privacy.whoCanSeeEmail ?? "nobody",
    whoCanSeeJoinedAt: privacy.whoCanSeeJoinedAt ?? "shared_workspace",
    whoCanSeeBiography: privacy.whoCanSeeBiography ?? "shared_workspace",
    whoCanSeeLinks: privacy.whoCanSeeLinks ?? "shared_workspace",
    whoCanSeeConnections: privacy.whoCanSeeConnections ?? "shared_workspace",
    whoCanSeeListening: privacy.whoCanSeeListening ?? "shared_workspace",
    // Older apps saved "workspace" here as an untouchable default; nobody ever chose it.
    whoCanAddToGroups:
      privacy.whoCanAddToGroups === "workspace"
        ? "everyone"
        : (privacy.whoCanAddToGroups ?? "everyone"),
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
  const edge = await prisma.contactRelationship.findUnique({
    where: { pairKey: directParticipantKey(userA, userB) },
    select: { status: true },
  });
  return edge?.status === "accepted";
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

export function audienceAllowsContext(
  audience: DmPrivacyAudience,
  context: { isContact: boolean; sharesWorkspace: boolean },
): boolean {
  if (audience === "everyone") return true;
  if (audience === "contacts") return context.isContact;
  if (audience === "shared_workspace") return context.sharesWorkspace;
  return false;
}

export async function canDiscoverUser(
  viewerId: string,
  subjectId: string,
  field: "username" | "displayName",
): Promise<boolean> {
  if (viewerId === subjectId) return true;
  const [privacy, contact, shared] = await Promise.all([
    loadDmPrivacy(subjectId),
    areContacts(viewerId, subjectId),
    shareWorkspace(viewerId, subjectId),
  ]);
  return audienceAllowsContext(
    field === "username" ? privacy.whoCanFindByUsername : privacy.whoCanFindByDisplayName,
    { isContact: contact, sharesWorkspace: shared },
  );
}

export async function canSendContactRequest(viewerId: string, subjectId: string): Promise<boolean> {
  const [privacy, contact, shared] = await Promise.all([
    loadDmPrivacy(subjectId),
    areContacts(viewerId, subjectId),
    shareWorkspace(viewerId, subjectId),
  ]);
  return audienceAllowsContext(privacy.whoCanSendContactRequest, {
    isContact: contact,
    sharesWorkspace: shared,
  });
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

/** Can `actorId` put `targetId` in a group, by creating one or inviting them? */
export async function canAddToGroup(actorId: string, targetId: string): Promise<boolean> {
  const messaging = await canMessageDirectly(actorId, targetId);
  if (!messaging.allowed) return false;
  const privacy = await loadDmPrivacy(targetId);
  if (privacy.whoCanAddToGroups === "nobody") return false;
  if (privacy.whoCanAddToGroups === "everyone") return true;
  if (await areContacts(actorId, targetId)) return true;
  return audienceAllows(privacy.whoCanAddToGroups, actorId, targetId);
}

export async function canSeePresence(viewerId: string, subjectId: string): Promise<boolean> {
  if (viewerId === subjectId) return true;
  const blocked = await prisma.userBlock.findFirst({
    where: {
      OR: [
        { blockerId: viewerId, blockedId: subjectId },
        { blockerId: subjectId, blockedId: viewerId },
      ],
    },
    select: { id: true },
  });
  if (blocked) return false;
  const privacy = await loadDmPrivacy(subjectId);
  return audienceAllows(privacy.whoCanSeeOnlineStatus, viewerId, subjectId);
}

export async function listPresenceViewerIds(subjectId: string): Promise<string[]> {
  const privacy = await loadDmPrivacy(subjectId);
  return listAudienceViewerIds(subjectId, privacy.whoCanSeeOnlineStatus);
}

/** Can `viewerId` see the external accounts `subjectId` linked and chose to show? */
export async function canSeeConnections(viewerId: string, subjectId: string): Promise<boolean> {
  if (viewerId === subjectId) return true;
  const privacy = await loadDmPrivacy(subjectId);
  return audienceAllows(privacy.whoCanSeeConnections, viewerId, subjectId);
}

/** What someone listens to is presence too: both audiences must allow the viewer. */
export async function canSeeListening(viewerId: string, subjectId: string): Promise<boolean> {
  if (viewerId === subjectId) return true;
  if (!(await canSeePresence(viewerId, subjectId))) return false;
  const privacy = await loadDmPrivacy(subjectId);
  return audienceAllows(privacy.whoCanSeeListening, viewerId, subjectId);
}

export async function listListeningViewerIds(subjectId: string): Promise<string[]> {
  const privacy = await loadDmPrivacy(subjectId);
  if (privacy.whoCanSeeListening === "nobody" || privacy.whoCanSeeOnlineStatus === "nobody") {
    return [subjectId];
  }
  const [presence, listening] = await Promise.all([
    listAudienceViewerIds(subjectId, privacy.whoCanSeeOnlineStatus),
    listAudienceViewerIds(subjectId, privacy.whoCanSeeListening),
  ]);
  const allowed = new Set(listening);
  return presence.filter((viewerId) => allowed.has(viewerId));
}

async function listAudienceViewerIds(
  subjectId: string,
  audience: DmPrivacyAudience,
): Promise<string[]> {
  let viewerIds: string[] = [];

  if (audience === "everyone") {
    const users = await prisma.user.findMany({
      where: { accountState: "active", deletedAt: null, disabledAt: null },
      select: { id: true },
    });
    viewerIds = users.map((user) => user.id);
  } else if (audience === "contacts") {
    const contacts = await prisma.contactRelationship.findMany({
      where: {
        status: "accepted",
        OR: [{ ownerId: subjectId }, { peerId: subjectId }],
      },
      select: { ownerId: true, peerId: true },
    });
    viewerIds = contacts.map((row) => (row.ownerId === subjectId ? row.peerId : row.ownerId));
  } else if (audience === "shared_workspace") {
    const memberships = await prisma.workspaceMember.findMany({
      where: { userId: subjectId },
      select: { workspaceId: true },
    });
    const viewers = memberships.length
      ? await prisma.workspaceMember.findMany({
          where: { workspaceId: { in: memberships.map((row) => row.workspaceId) } },
          select: { userId: true },
          distinct: ["userId"],
        })
      : [];
    viewerIds = viewers.map((row) => row.userId);
  }

  const blocked = await prisma.userBlock.findMany({
    where: {
      OR: [{ blockerId: subjectId }, { blockedId: subjectId }],
    },
    select: { blockerId: true, blockedId: true },
  });
  const blockedIds = new Set(
    blocked.map((row) => (row.blockerId === subjectId ? row.blockedId : row.blockerId)),
  );
  return [...new Set([subjectId, ...viewerIds])].filter(
    (viewerId) => viewerId === subjectId || !blockedIds.has(viewerId),
  );
}

/** Can `viewerId` see `subjectId`'s email address? */
export async function canSeeEmail(viewerId: string, subjectId: string): Promise<boolean> {
  if (viewerId === subjectId) return true;
  const privacy = await loadDmPrivacy(subjectId);
  return audienceAllows(privacy.whoCanSeeEmail, viewerId, subjectId);
}

/** Can `viewerId` see when `subjectId` joined a workspace? */
export async function canSeeJoinedAt(viewerId: string, subjectId: string): Promise<boolean> {
  if (viewerId === subjectId) return true;
  const privacy = await loadDmPrivacy(subjectId);
  return audienceAllows(privacy.whoCanSeeJoinedAt, viewerId, subjectId);
}

/** Can `viewerId` see `subjectId`'s last active time? */
export async function canSeeLastActive(viewerId: string, subjectId: string): Promise<boolean> {
  if (viewerId === subjectId) return true;
  const privacy = await loadDmPrivacy(subjectId);
  return audienceAllows(privacy.whoCanSeeLastActive, viewerId, subjectId);
}

export async function canSeeBiography(viewerId: string, subjectId: string): Promise<boolean> {
  if (viewerId === subjectId) return true;
  const privacy = await loadDmPrivacy(subjectId);
  return audienceAllows(privacy.whoCanSeeBiography, viewerId, subjectId);
}

export async function canSeeLinks(viewerId: string, subjectId: string): Promise<boolean> {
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
