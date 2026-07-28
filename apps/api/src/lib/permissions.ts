import {
  hasWorkspacePermission as sharedHasWorkspacePermission,
  roleAtLeast,
  type WorkspaceRoleName,
} from "@orrbit/shared";
import { prisma } from "./prisma.js";
import { ForbiddenError, NotFoundError } from "./errors.js";
import { redis } from "./redis.js";
import {
  permissionValue,
  resolvePermissionDocuments,
} from "./permission-resolution.js";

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
    select: {
      role: true,
      workspace: { select: { deletedAt: true, lifecycleState: true } },
    },
  });

  if (
    !membership ||
    membership.workspace.deletedAt ||
    membership.workspace.lifecycleState !== "active"
  ) {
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

/** Allow workspace role defaults or members granted a custom permission. */
export async function requireWorkspacePermission(
  userId: string,
  workspaceId: string,
  permission: string,
): Promise<WorkspaceMembershipContext> {
  const membership = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: {
      role: true,
      id: true,
      permissionOverrides: true,
      updatedAt: true,
      workspace: {
        select: {
          deletedAt: true,
          lifecycleState: true,
          permissionVersion: true,
        },
      },
      customRole: { select: { permissions: true } },
    },
  });
  if (
    !membership ||
    membership.workspace.deletedAt ||
    membership.workspace.lifecycleState !== "active"
  ) {
    throw new NotFoundError("Workspace not found");
  }
  const context = { workspaceId, userId, role: membership.role };
  const key = `authz:${workspaceId}:${membership.workspace.permissionVersion}:${userId}:${permission}`;
  const cached = await cacheGet(key);
  if (cached === true) return context;
  if (cached === false) {
    throw new ForbiddenError(`This action requires the ${permission} permission`);
  }
  const allowed = resolvePermissionDocuments(
    membership.role,
    membership.customRole?.permissions,
    membership.permissionOverrides,
    permission,
  );
  await cacheSet(key, allowed);
  if (allowed) {
    return context;
  }
  throw new ForbiddenError(`This action requires the ${permission} permission`);
}

async function cacheGet(key: string): Promise<boolean | undefined> {
  try {
    const value = await Promise.race([
      redis.get(key),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 100)),
    ]);
    return value === "1" ? true : value === "0" ? false : undefined;
  } catch {
    return undefined;
  }
}

async function cacheSet(key: string, allowed: boolean): Promise<void> {
  try {
    await Promise.race([
      redis.set(key, allowed ? "1" : "0", "EX", 60),
      new Promise<void>((resolve) => setTimeout(resolve, 100)),
    ]);
  } catch {
    // PostgreSQL result remains authoritative; cache failure never grants access.
  }
}

export async function invalidateWorkspacePermissions(workspaceId: string): Promise<void> {
  await prisma.workspace.update({
    where: { id: workspaceId },
    data: { permissionVersion: { increment: 1 } },
  });
}

export async function requireChannelPermission(
  userId: string,
  channelId: string,
  permission: string,
): Promise<ChannelAccessContext> {
  const access = await requireChannelAccess(userId, channelId);
  const membership = await prisma.workspaceMember.findUniqueOrThrow({
    where: { workspaceId_userId: { workspaceId: access.workspaceId, userId } },
    select: {
      id: true,
      role: true,
      customRoleId: true,
      customRole: { select: { permissions: true } },
      permissionOverrides: true,
    },
  });
  if (membership.role === "owner") return access;
  const overrides = await prisma.channelPermissionOverride.findMany({
    where: {
      channelId,
      OR: [
        { subjectType: "member", subjectId: membership.id },
        ...(membership.customRoleId
          ? [{ subjectType: "role", subjectId: membership.customRoleId }]
          : []),
      ],
    },
    select: { subjectType: true, permissions: true },
  });
  const memberChannel = overrides.find((row) => row.subjectType === "member");
  const roleChannel = overrides.find((row) => row.subjectType === "role");
  const values = [
    permissionValue(memberChannel?.permissions, permission),
    permissionValue(roleChannel?.permissions, permission),
    permissionValue(membership.permissionOverrides, permission),
    permissionValue(membership.customRole?.permissions, permission),
  ];
  const decision = values.find((value) => value !== undefined);
  if (decision ?? sharedHasWorkspacePermission(membership.role, null, permission)) {
    return access;
  }
  throw new ForbiddenError(`This action requires the ${permission} permission`);
}

export async function requireCanManageMember(
  actorId: string,
  workspaceId: string,
  targetRole: WorkspaceRoleName,
): Promise<void> {
  const actor = await requireWorkspacePermission(
    actorId,
    workspaceId,
    "manage.members",
  );
  if (!roleAtLeast(actor.role, "owner") && roleAtLeast(targetRole, actor.role)) {
    throw new ForbiddenError("You cannot manage an equal or higher workspace role");
  }
}

export async function requireCanGrantPermissions(
  actorId: string,
  workspaceId: string,
  document: Record<string, boolean>,
): Promise<void> {
  const enabled = Object.entries(document)
    .filter(([, value]) => value)
    .map(([permission]) => permission);
  for (const permission of enabled) {
    await requireWorkspacePermission(actorId, workspaceId, permission);
  }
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
      workspace: { deletedAt: null, lifecycleState: "active" },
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
