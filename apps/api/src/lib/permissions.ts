import { roleAtLeast, type WorkspaceRoleName } from "@orrbit/shared";
import { prisma } from "./prisma.js";
import { ForbiddenError, NotFoundError } from "./errors.js";

/**
 * Central server-side permission helpers. Every sensitive action funnels
 * through these so authorization is never left to the client.
 */

export interface WorkspaceMembershipContext {
  workspaceId: string;
  userId: string;
  role: WorkspaceRoleName;
}

/** Ensure the user is a member of the workspace; returns their membership. */
export async function requireWorkspaceMembership(
  userId: string,
  workspaceId: string,
): Promise<WorkspaceMembershipContext> {
  const membership = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true, workspace: { select: { deletedAt: true } } },
  });

  if (!membership || membership.workspace.deletedAt) {
    // Do not leak existence of workspaces the user cannot see.
    throw new NotFoundError("Workspace not found");
  }

  return { workspaceId, userId, role: membership.role };
}

/** Ensure the user meets a minimum workspace role. */
export async function requireWorkspaceRole(
  userId: string,
  workspaceId: string,
  minimumRole: WorkspaceRoleName,
): Promise<WorkspaceMembershipContext> {
  const membership = await requireWorkspaceMembership(userId, workspaceId);
  if (!roleAtLeast(membership.role, minimumRole)) {
    throw new ForbiddenError(`This action requires the ${minimumRole} role`);
  }
  return membership;
}

/** Allow workspace admins/owners or members granted a custom permission. */
export async function requireWorkspacePermission(
  userId: string,
  workspaceId: string,
  permission: string,
): Promise<WorkspaceMembershipContext> {
  const membership = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: {
      role: true,
      workspace: { select: { deletedAt: true } },
      customRole: { select: { permissions: true } },
    },
  });
  if (!membership || membership.workspace.deletedAt) {
    throw new NotFoundError("Workspace not found");
  }
  const context = { workspaceId, userId, role: membership.role };
  if (roleAtLeast(membership.role, "admin")) return context;
  const permissions = membership.customRole?.permissions;
  if (
    permissions &&
    typeof permissions === "object" &&
    !Array.isArray(permissions) &&
    permissions[permission] === true
  ) {
    return context;
  }
  throw new ForbiddenError(`This action requires the ${permission} permission`);
}

export interface ChannelAccessContext {
  channelId: string;
  workspaceId: string;
  userId: string;
  role: WorkspaceRoleName;
  channelType: "public" | "private";
}

export interface ConversationAccessContext {
  conversationId: string;
  workspaceId: string;
  userId: string;
  role: WorkspaceRoleName;
}

/** Ensure a conversation exists and the user belongs to its workspace. */
export async function requireConversationAccess(
  userId: string,
  conversationId: string,
): Promise<ConversationAccessContext> {
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, deletedAt: null },
    select: { id: true, workspaceId: true },
  });
  if (!conversation) {
    throw new NotFoundError("Conversation not found");
  }

  const membership = await requireWorkspaceMembership(
    userId,
    conversation.workspaceId,
  );
  return {
    conversationId: conversation.id,
    workspaceId: conversation.workspaceId,
    userId,
    role: membership.role,
  };
}

/** Validate that every user is an active member of the workspace. */
export async function requireWorkspaceUsers(
  workspaceId: string,
  userIds: readonly string[],
): Promise<void> {
  const uniqueIds = [...new Set(userIds)];
  if (uniqueIds.length === 0) return;

  const count = await prisma.workspaceMember.count({
    where: {
      workspaceId,
      userId: { in: uniqueIds },
      user: { deletedAt: null },
      workspace: { deletedAt: null },
    },
  });
  if (count !== uniqueIds.length) {
    throw new NotFoundError("One or more users do not belong to this workspace");
  }
}

/** Validate that every team belongs to the workspace. */
export async function requireWorkspaceTeams(
  workspaceId: string,
  teamIds: readonly string[],
): Promise<void> {
  const uniqueIds = [...new Set(teamIds)];
  if (uniqueIds.length === 0) return;
  const count = await prisma.team.count({
    where: { id: { in: uniqueIds }, workspaceId, deletedAt: null },
  });
  if (count !== uniqueIds.length) {
    throw new NotFoundError("One or more teams do not belong to this workspace");
  }
}

/** Validate that every label belongs to the workspace. */
export async function requireWorkspaceLabels(
  workspaceId: string,
  labelIds: readonly string[],
): Promise<void> {
  const uniqueIds = [...new Set(labelIds)];
  if (uniqueIds.length === 0) return;
  const count = await prisma.label.count({
    where: { id: { in: uniqueIds }, workspaceId, deletedAt: null },
  });
  if (count !== uniqueIds.length) {
    throw new NotFoundError("One or more labels do not belong to this workspace");
  }
}

/** Validate an optional folder belongs to the workspace. */
export async function requireWorkspaceFolder(
  workspaceId: string,
  folderId: string | null | undefined,
): Promise<void> {
  if (!folderId) return;
  const folder = await prisma.folder.findFirst({
    where: { id: folderId, workspaceId, deletedAt: null },
    select: { id: true },
  });
  if (!folder) throw new NotFoundError("Folder not found in this workspace");
}

/** Validate an optional channel belongs to the workspace and is accessible. */
export async function requireWorkspaceChannel(
  userId: string,
  workspaceId: string,
  channelId: string | null | undefined,
): Promise<void> {
  if (!channelId) return;
  const access = await requireChannelAccess(userId, channelId);
  if (access.workspaceId !== workspaceId) {
    throw new NotFoundError("Channel not found in this workspace");
  }
}

/**
 * Ensure the user can access a channel:
 *  - the channel exists and is not soft-deleted
 *  - the user is a member of the owning workspace
 *  - for private channels, the user is an explicit channel member
 */
export async function requireChannelAccess(
  userId: string,
  channelId: string,
): Promise<ChannelAccessContext> {
  const channel = await prisma.channel.findFirst({
    where: { id: channelId, deletedAt: null },
    select: { id: true, workspaceId: true, type: true },
  });

  if (!channel) {
    throw new NotFoundError("Channel not found");
  }

  const membership = await requireWorkspaceMembership(userId, channel.workspaceId);

  if (channel.type === "private") {
    const channelMember = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId, userId } },
      select: { id: true },
    });
    // Workspace admins/owners retain access to private channels.
    if (!channelMember && !roleAtLeast(membership.role, "admin")) {
      throw new ForbiddenError("You do not have access to this channel");
    }
  }

  return {
    channelId: channel.id,
    workspaceId: channel.workspaceId,
    userId,
    role: membership.role,
    channelType: channel.type,
  };
}
