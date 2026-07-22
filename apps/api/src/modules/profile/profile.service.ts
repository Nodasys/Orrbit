import type {
  CompactProfileDTO,
  FullProfileDTO,
  ProfileAvailableAction,
  ProfileBadgeDTO,
  ProfileCustomStatusDTO,
  ProfileMutualWorkspaceDTO,
  ProfileRelationshipState,
  ProfileRoleChipDTO,
} from "@orrbit/shared";
import {
  PROFILE_BADGES,
  computeEffectivePresence,
  decodeProfileBanner,
  normalizeManualPresence,
} from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { ForbiddenError, NotFoundError } from "../../lib/errors.js";
import * as redisPresence from "../../websocket/presence.js";
import {
  areContacts,
  canMessageDirectly,
  canSeeBiography,
  canSeeJoinedAt,
  canSeeLastActive,
  canSeeLinks,
  canSeePresence,
  listSharedWorkspaces,
  loadDmPrivacy,
  resolveVisibleEmail,
  shareWorkspace,
} from "../dm/privacy.resolver.js";
import { getBlockState } from "../dm/dm-access.js";

function parseCustomStatus(
  text: string | null,
  expiresAt: Date | null,
): ProfileCustomStatusDTO | null {
  if (!text?.trim()) return null;
  if (expiresAt && expiresAt.getTime() <= Date.now()) return null;
  const trimmed = text.trim();
  const emojiMatch = /^(\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*)\s*/u.exec(
    trimmed,
  );
  if (emojiMatch) {
    return {
      emoji: emojiMatch[1] ?? null,
      text: trimmed.slice(emojiMatch[0].length).trim() || trimmed,
      expiresAt: expiresAt?.toISOString() ?? null,
    };
  }
  return { emoji: null, text: trimmed, expiresAt: expiresAt?.toISOString() ?? null };
}

async function resolveRelationship(
  viewerId: string,
  subjectId: string,
): Promise<{
  relationship: ProfileRelationshipState;
  contactRequestId: string | null;
}> {
  if (viewerId === subjectId) {
    return { relationship: "self", contactRequestId: null };
  }

  const blocks = await getBlockState(viewerId, subjectId);
  if (blocks.blockedByMe) return { relationship: "blocked_by_me", contactRequestId: null };
  if (blocks.blockedMe) return { relationship: "blocked_me", contactRequestId: null };

  const edge = await prisma.contactRelationship.findFirst({
    where: {
      OR: [
        { ownerId: viewerId, peerId: subjectId },
        { ownerId: subjectId, peerId: viewerId },
      ],
      status: { in: ["pending", "accepted"] },
    },
  });

  if (edge?.status === "accepted") {
    return { relationship: "contact", contactRequestId: edge.id };
  }
  if (edge?.status === "pending") {
    if (edge.ownerId === viewerId) {
      return { relationship: "outgoing_request", contactRequestId: edge.id };
    }
    return { relationship: "incoming_request", contactRequestId: edge.id };
  }

  const messaging = await canMessageDirectly(viewerId, subjectId);
  if (!messaging.allowed && !messaging.requiresRequest) {
    return { relationship: "messaging_restricted", contactRequestId: null };
  }

  return { relationship: "none", contactRequestId: null };
}

function buildActions(input: {
  isSelf: boolean;
  relationship: ProfileRelationshipState;
  canMessage: boolean;
  messagingReason: string | null;
}): ProfileAvailableAction[] {
  const actions: ProfileAvailableAction[] = ["VIEW_FULL_PROFILE", "COPY_USERNAME"];
  if (input.isSelf) {
    actions.push("EDIT_PROFILE");
    return actions;
  }
  actions.push("SET_NICKNAME", "SET_NOTE", "REPORT", "COPY_USER_ID");

  switch (input.relationship) {
    case "blocked_by_me":
      actions.push("UNBLOCK");
      break;
    case "blocked_me":
      break;
    case "incoming_request":
      actions.push("ACCEPT_CONTACT", "DECLINE_CONTACT", "BLOCK");
      if (input.canMessage) actions.push("SEND_MESSAGE");
      break;
    case "outgoing_request":
      actions.push("CANCEL_CONTACT", "BLOCK");
      if (input.canMessage) actions.push("SEND_MESSAGE");
      break;
    case "contact":
      actions.push("REMOVE_CONTACT", "BLOCK", "OPEN_CONVERSATION");
      if (input.canMessage) actions.push("SEND_MESSAGE");
      break;
    case "messaging_restricted":
      actions.push("ADD_CONTACT", "BLOCK");
      break;
    default:
      actions.push("ADD_CONTACT", "BLOCK");
      if (input.canMessage) actions.push("SEND_MESSAGE");
      break;
  }
  return actions;
}

function buildBadges(input: {
  isInstanceOwner: boolean;
  workspaceRole: "owner" | "admin" | "member" | null;
}): ProfileBadgeDTO[] {
  const badges: ProfileBadgeDTO[] = [];
  if (input.isInstanceOwner) {
    badges.push({
      id: "instance_owner",
      labelKey: PROFILE_BADGES.instance_owner.labelKey,
    });
  }
  if (input.workspaceRole === "owner") {
    badges.push({
      id: "workspace_owner",
      labelKey: PROFILE_BADGES.workspace_owner.labelKey,
    });
  } else if (input.workspaceRole === "admin") {
    badges.push({
      id: "workspace_admin",
      labelKey: PROFILE_BADGES.workspace_admin.labelKey,
    });
  }
  return badges;
}

async function loadSubjectOrThrow(subjectId: string) {
  const user = await prisma.user.findFirst({
    where: { id: subjectId, deletedAt: null, disabledAt: null },
  });
  if (!user) throw new NotFoundError("User not found");
  return user;
}

/** Viewer must share a workspace OR be contacts OR be self — otherwise no profile. */
async function assertCanViewProfile(viewerId: string, subjectId: string): Promise<void> {
  if (viewerId === subjectId) return;
  if (await areContacts(viewerId, subjectId)) return;
  if (await shareWorkspace(viewerId, subjectId)) return;
  throw new ForbiddenError("You cannot view this profile");
}

export async function getCompactProfile(
  viewerId: string,
  subjectId: string,
  options: { workspaceId?: string | null } = {},
): Promise<CompactProfileDTO> {
  await assertCanViewProfile(viewerId, subjectId);
  const user = await loadSubjectOrThrow(subjectId);
  const isSelf = viewerId === subjectId;

  const workspaceId = options.workspaceId ?? null;
  let membership: {
    role: "owner" | "admin" | "member";
    workspaceDisplayName: string | null;
    createdAt: Date;
    customRole: { id: string; name: string; color: string } | null;
  } | null = null;

  if (workspaceId) {
    // Only expose the subject's workspace context (role, nickname) when the
    // viewer is themselves a member of that workspace. Otherwise a viewer who
    // shares any single workspace could probe the subject's role/nickname in
    // unrelated workspaces by passing an arbitrary workspaceId.
    const viewerIsMember =
      isSelf ||
      (await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: viewerId } },
        select: { userId: true },
      })) !== null;

    if (viewerIsMember) {
      const row = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: subjectId } },
        select: {
          role: true,
          workspaceDisplayName: true,
          createdAt: true,
          customRole: { select: { id: true, name: true, color: true } },
        },
      });
      membership = row;
    }
  }

  const [
    rel,
    email,
    showJoined,
    showPresence,
    showBio,
    nicknameRow,
    mutual,
    messaging,
  ] = await Promise.all([
    resolveRelationship(viewerId, subjectId),
    resolveVisibleEmail(viewerId, subjectId, user.email),
    canSeeJoinedAt(viewerId, subjectId),
    canSeePresence(viewerId, subjectId),
    canSeeBiography(viewerId, subjectId),
    prisma.userNickname.findUnique({
      where: { ownerId_targetId: { ownerId: viewerId, targetId: subjectId } },
      select: { nickname: true },
    }),
    listSharedWorkspaces(viewerId, subjectId),
    canMessageDirectly(viewerId, subjectId),
  ]);

  const isConnected = showPresence ? await redisPresence.isConnected(subjectId) : false;
  const manualStatus = normalizeManualPresence(user.presenceStatus);
  const activityState =
    showPresence && isConnected
      ? await redisPresence.getActivityState(subjectId)
      : "disconnected";
  const presence = showPresence
    ? computeEffectivePresence({ manualStatus, activityState, isConnected })
    : null;

  const roles: ProfileRoleChipDTO[] = [];
  if (membership) {
    roles.push({
      id: `builtin:${membership.role}`,
      name: membership.role,
      color: membership.role === "owner" ? "#f59e0b" : membership.role === "admin" ? "#3b82f6" : null,
      description: null,
      kind: "builtin",
    });
    if (membership.customRole) {
      roles.push({
        id: membership.customRole.id,
        name: membership.customRole.name,
        color: membership.customRole.color,
        description: null,
        kind: "custom",
      });
    }
  }

  const canMessage =
    !isSelf &&
    (messaging.allowed || messaging.requiresRequest) &&
    rel.relationship !== "blocked_by_me" &&
    rel.relationship !== "blocked_me";

  let messagingUnavailableReason: string | null = null;
  if (!isSelf && !canMessage) {
    if (rel.relationship === "blocked_by_me") {
      messagingUnavailableReason = "profile.reason.blockedByYou";
    } else if (rel.relationship === "blocked_me") {
      messagingUnavailableReason = "profile.reason.blockedYou";
    } else {
      messagingUnavailableReason = "profile.reason.privacyBlocksMessaging";
    }
  }

  const bio = showBio ? user.biography?.trim() || null : null;

  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName ?? user.username ?? "",
    workspaceDisplayName: membership?.workspaceDisplayName ?? null,
    personalNickname: nicknameRow?.nickname ?? null,
    avatarUrl: user.avatarUrl,
    banner: decodeProfileBanner(user.profileBannerUrl),
    presence,
    customStatus: parseCustomStatus(user.customStatus, user.statusExpiresAt),
    biographyPreview: bio ? bio.slice(0, 160) : null,
    badges: buildBadges({
      isInstanceOwner: user.isInstanceOwner,
      workspaceRole: membership?.role ?? null,
    }),
    roles,
    mutualWorkspaceCount: isSelf ? mutual.length : mutual.length,
    relationship: rel.relationship,
    availableActions: buildActions({
      isSelf,
      relationship: rel.relationship,
      canMessage,
      messagingReason: messagingUnavailableReason,
    }),
    email: email || null,
    joinedWorkspaceAt:
      showJoined && membership ? membership.createdAt.toISOString() : null,
    accountType: "user",
    isSelf,
    messagingUnavailableReason,
  };
}

export async function getFullProfile(
  viewerId: string,
  subjectId: string,
  options: { workspaceId?: string | null } = {},
): Promise<FullProfileDTO> {
  const compact = await getCompactProfile(viewerId, subjectId, options);
  const user = await loadSubjectOrThrow(subjectId);
  const [showBio, showLinks, showLastActive, mutual, note] = await Promise.all([
    canSeeBiography(viewerId, subjectId),
    canSeeLinks(viewerId, subjectId),
    canSeeLastActive(viewerId, subjectId),
    listSharedWorkspaces(viewerId, subjectId),
    prisma.userPrivateNote.findUnique({
      where: { ownerId_targetId: { ownerId: viewerId, targetId: subjectId } },
      select: { note: true },
    }),
  ]);

  const subjectPrivacy = await loadDmPrivacy(subjectId);
  const showAccountCreated =
    viewerId === subjectId ||
    (await canSeeJoinedAt(viewerId, subjectId)); // reuse joined visibility for account age for now

  const mutualWorkspaces: ProfileMutualWorkspaceDTO[] = mutual.map((ws) => ({
    id: ws.id,
    name: ws.name,
    iconUrl: ws.iconUrl,
    roleSummary: null,
  }));

  // If subject hid shared workspaces from compact count path, mutual is already empty.
  void subjectPrivacy;

  return {
    ...compact,
    biography: showBio ? user.biography : null,
    websiteUrl: showLinks ? user.websiteUrl : null,
    socialLinks: showLinks
      ? Array.isArray(user.socialLinks)
        ? user.socialLinks.filter((v): v is string => typeof v === "string")
        : []
      : [],
    location: showLinks ? user.location : null,
    timeZone: showLinks ? user.timeZone : null,
    mutualWorkspaces,
    privateNote: note?.note ?? null,
    jobTitle: showBio ? user.jobTitle : null,
    company: showBio ? user.company : null,
    memberSinceOrrbit: showAccountCreated ? user.createdAt.toISOString() : null,
    lastActiveAt: showLastActive ? user.lastSeenAt?.toISOString() ?? null : null,
  };
}
