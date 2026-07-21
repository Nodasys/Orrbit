import type {
  AddWorkspaceMemberInput,
  MemberListQuery,
  UpdateWorkspaceMemberInput,
  WorkspaceMemberDTO,
} from "@orrbit/shared";
import { computeEffectivePresence, normalizeManualPresence } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../lib/errors.js";
import { WORKSPACE_PERMISSIONS } from "@orrbit/shared";
import { toUserDTO } from "../../lib/mappers.js";
import {
  requireWorkspaceMembership,
  requireWorkspacePermission,
} from "../../lib/permissions.js";
import { recordAuditEvent } from "../settings/audit.service.js";
import * as redisPresence from "../../websocket/presence.js";
import { resolveVisibleEmail, canSeeJoinedAt, canSeeLastActive, canSeePresence } from "../dm/privacy.resolver.js";

async function toMemberDTO(
  viewerId: string,
  member: {
    id: string;
    role: "owner" | "admin" | "member";
    customRoleId: string | null;
    workspaceDisplayName: string | null;
    createdAt: Date;
    updatedAt: Date;
    user: Parameters<typeof toUserDTO>[0] & {
      presenceStatus: string;
      lastSeenAt: Date | null;
    };
  },
): Promise<WorkspaceMemberDTO> {
  const showPresence = await canSeePresence(viewerId, member.user.id);
  const isConnected = showPresence ? await redisPresence.isConnected(member.user.id) : false;
  const manualStatus = normalizeManualPresence(member.user.presenceStatus);
  const activityState =
    showPresence && isConnected
      ? await redisPresence.getActivityState(member.user.id)
      : "disconnected";
  const email = await resolveVisibleEmail(viewerId, member.user.id, member.user.email);
  const showJoinedAt = await canSeeJoinedAt(viewerId, member.user.id);
  const showLastActive = await canSeeLastActive(viewerId, member.user.id);
  return {
    id: member.id,
    role: member.role,
    customRoleId: member.customRoleId,
    user: toUserDTO(member.user, { email }),
    workspaceDisplayName: member.workspaceDisplayName,
    presenceStatus: showPresence
      ? computeEffectivePresence({
          manualStatus,
          activityState,
          isConnected,
        })
      : "offline",
    isConnected,
    lastSeenAt: showLastActive ? member.user.lastSeenAt?.toISOString() ?? null : null,
    createdAt: showJoinedAt ? member.createdAt.toISOString() : null,
    updatedAt: member.updatedAt.toISOString(),
  };
}

async function validateCustomRole(workspaceId: string, customRoleId?: string | null) {
  if (!customRoleId) return;
  const role = await prisma.workspaceRoleDefinition.findFirst({
    where: { id: customRoleId, workspaceId },
    select: { id: true },
  });
  if (!role) throw new NotFoundError("Custom role not found");
}

export async function listMembers(
  userId: string,
  workspaceId: string,
  query: MemberListQuery,
) {
  await requireWorkspaceMembership(userId, workspaceId);
  const members = await prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      ...(query.role ? { role: query.role } : {}),
      user: {
        deletedAt: null,
        ...(query.search
          ? {
              OR: [
                { displayName: { contains: query.search, mode: "insensitive" } },
                { email: { contains: query.search, mode: "insensitive" } },
                { username: { contains: query.search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
    },
    include: { user: true },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    cursor: query.cursor ? { id: query.cursor } : undefined,
    skip: query.cursor ? 1 : 0,
    take: query.limit + 1,
  });
  const hasMore = members.length > query.limit;
  const page = members.slice(0, query.limit);
  return {
    members: await Promise.all(page.map((member) => toMemberDTO(userId, member))),
    nextCursor: hasMore ? page.at(-1)?.id ?? null : null,
  };
}

export async function addMember(
  actorId: string,
  workspaceId: string,
  input: AddWorkspaceMemberInput,
): Promise<WorkspaceMemberDTO> {
  await requireWorkspacePermission(
    actorId,
    workspaceId,
    WORKSPACE_PERMISSIONS.MANAGE_MEMBERS,
  );
  if (input.role === "owner") {
    throw new ForbiddenError("Workspace ownership must be transferred explicitly");
  }
  await validateCustomRole(workspaceId, input.customRoleId);
  const user = await prisma.user.findFirst({
    where: { email: input.email, deletedAt: null, disabledAt: null },
  });
  if (!user) {
    throw new NotFoundError(
      "No active Orrbit account uses this email; external invitations are unavailable",
    );
  }
  const existing = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: user.id } },
  });
  if (existing) throw new ConflictError("User is already a workspace member");
  const member = await prisma.workspaceMember.create({
    data: {
      workspaceId,
      userId: user.id,
      role: input.role,
      customRoleId: input.customRoleId,
    },
    include: { user: true },
  });
  await recordAuditEvent({
    actorId,
    workspaceId,
    action: "workspace.member_added",
    targetType: "workspace_member",
    targetId: member.id,
    metadata: { userId: user.id, role: member.role },
  });
  return await toMemberDTO(actorId, member);
}

export async function updateMember(
  actorId: string,
  workspaceId: string,
  memberId: string,
  input: UpdateWorkspaceMemberInput,
): Promise<WorkspaceMemberDTO> {
  await requireWorkspacePermission(
    actorId,
    workspaceId,
    WORKSPACE_PERMISSIONS.MANAGE_MEMBERS,
  );
  const target = await prisma.workspaceMember.findFirst({
    where: { id: memberId, workspaceId },
  });
  if (!target) throw new NotFoundError("Workspace member not found");
  if (target.role === "owner" || input.role === "owner") {
    throw new ForbiddenError("The workspace owner role cannot be changed here");
  }
  await validateCustomRole(workspaceId, input.customRoleId);
  const member = await prisma.workspaceMember.update({
    where: { id: memberId },
    data: input,
    include: { user: true },
  });
  await recordAuditEvent({
    actorId,
    workspaceId,
    action: "workspace.member_updated",
    targetType: "workspace_member",
    targetId: member.id,
    metadata: { role: member.role, customRoleId: member.customRoleId },
  });
  return await toMemberDTO(actorId, member);
}

export async function removeMember(
  actorId: string,
  workspaceId: string,
  memberId: string,
): Promise<void> {
  await requireWorkspacePermission(
    actorId,
    workspaceId,
    WORKSPACE_PERMISSIONS.MANAGE_MEMBERS,
  );
  const target = await prisma.workspaceMember.findFirst({
    where: { id: memberId, workspaceId },
  });
  if (!target) throw new NotFoundError("Workspace member not found");
  if (target.role === "owner") {
    throw new ForbiddenError("The workspace owner cannot be removed");
  }
  await prisma.workspaceMember.delete({ where: { id: memberId } });
  await recordAuditEvent({
    actorId,
    workspaceId,
    action: "workspace.member_removed",
    targetType: "user",
    targetId: target.userId,
  });
}

export async function leaveWorkspace(
  userId: string,
  workspaceId: string,
): Promise<void> {
  const membership = await requireWorkspaceMembership(userId, workspaceId);
  if (membership.role === "owner") {
    throw new ForbiddenError("Transfer workspace ownership before leaving");
  }
  await prisma.workspaceMember.delete({
    where: { workspaceId_userId: { workspaceId, userId } },
  });
  await recordAuditEvent({
    actorId: userId,
    workspaceId,
    action: "workspace.member_left",
    targetType: "user",
    targetId: userId,
  });
}

export async function updateMyWorkspaceProfile(
  userId: string,
  workspaceId: string,
  displayName: string | null,
): Promise<WorkspaceMemberDTO> {
  await requireWorkspaceMembership(userId, workspaceId);
  const member = await prisma.workspaceMember.update({
    where: { workspaceId_userId: { workspaceId, userId } },
    data: {
      workspaceDisplayName: displayName,
      nicknameUpdatedAt: new Date(),
    },
    include: { user: true },
  });
  return await toMemberDTO(userId, member);
}
