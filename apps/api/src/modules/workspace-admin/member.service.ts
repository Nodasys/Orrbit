import type {
  AddWorkspaceMemberInput,
  MemberListQuery,
  UpdateWorkspaceMemberInput,
  WorkspaceMemberDTO,
} from "@orrbit/shared";
import {
  computeEffectivePresence,
  normalizeManualPresence,
  WORKSPACE_PERMISSIONS,
} from "@orrbit/shared";
import { ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { toUserDTO } from "../../lib/mappers.js";
import {
  requireCanManageMember,
  requireWorkspaceMembership,
  requireWorkspacePermission,
} from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { revokeWorkspaceRoom } from "../../websocket/emitter.js";
import * as redisPresence from "../../websocket/presence.js";
import {
  canSeeJoinedAt,
  canSeeLastActive,
  canSeePresence,
  resolveVisibleEmail,
} from "../dm/privacy.resolver.js";
import { notifyMemberJoined } from "../integrations/webhook.service.js";
import { recordAuditEvent } from "../settings/audit.service.js";
import { appendSyncEvent, dispatchSyncEvent } from "../sync/sync.service.js";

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
    lastSeenAt: showLastActive ? (member.user.lastSeenAt?.toISOString() ?? null) : null,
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

export async function listMembers(userId: string, workspaceId: string, query: MemberListQuery) {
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
    nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
  };
}

export async function addMember(
  actorId: string,
  workspaceId: string,
  input: AddWorkspaceMemberInput,
): Promise<WorkspaceMemberDTO> {
  await requireWorkspacePermission(actorId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_MEMBERS);
  if (input.role === "owner") {
    throw new ForbiddenError("Workspace ownership must be transferred explicitly");
  }
  await requireCanManageMember(actorId, workspaceId, input.role);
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
  const { member, eventId } = await prisma.$transaction(async (tx) => {
    const member = await tx.workspaceMember.create({
      data: {
        workspaceId,
        userId: user.id,
        role: input.role,
        customRoleId: input.customRoleId,
      },
      include: { user: true },
    });
    await tx.workspace.update({
      where: { id: workspaceId },
      data: { permissionVersion: { increment: 1 } },
    });
    const event = await appendSyncEvent(tx, {
      scopeKind: "workspace",
      scopeId: workspaceId,
      workspaceId,
      type: "member.added",
      entityType: "workspace_member",
      entityId: member.id,
      actorId,
      payload: { userId: user.id, role: member.role },
    });
    return { member, eventId: event.id };
  });
  await dispatchSyncEvent(eventId);
  await recordAuditEvent({
    actorId,
    workspaceId,
    action: "workspace.member_added",
    targetType: "workspace_member",
    targetId: member.id,
    metadata: { userId: user.id, role: member.role },
  });
  notifyMemberJoined(workspaceId, member.user.displayName);
  return await toMemberDTO(actorId, member);
}

export async function updateMember(
  actorId: string,
  workspaceId: string,
  memberId: string,
  input: UpdateWorkspaceMemberInput,
): Promise<WorkspaceMemberDTO> {
  await requireWorkspacePermission(actorId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_MEMBERS);
  const target = await prisma.workspaceMember.findFirst({
    where: { id: memberId, workspaceId },
  });
  if (!target) throw new NotFoundError("Workspace member not found");
  if (target.role === "owner" || input.role === "owner") {
    throw new ForbiddenError("The workspace owner role cannot be changed here");
  }
  await requireCanManageMember(actorId, workspaceId, target.role);
  if (input.role) await requireCanManageMember(actorId, workspaceId, input.role);
  await validateCustomRole(workspaceId, input.customRoleId);
  const { member, eventId } = await prisma.$transaction(async (tx) => {
    const member = await tx.workspaceMember.update({
      where: { id: memberId },
      data: input,
      include: { user: true },
    });
    await tx.workspace.update({
      where: { id: workspaceId },
      data: { permissionVersion: { increment: 1 } },
    });
    const event = await appendSyncEvent(tx, {
      scopeKind: "workspace",
      scopeId: workspaceId,
      workspaceId,
      type: "member.roles.updated",
      entityType: "workspace_member",
      entityId: member.id,
      actorId,
      payload: { userId: member.userId, role: member.role },
    });
    return { member, eventId: event.id };
  });
  await dispatchSyncEvent(eventId);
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
  await requireWorkspacePermission(actorId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_MEMBERS);
  const target = await prisma.workspaceMember.findFirst({
    where: { id: memberId, workspaceId },
  });
  if (!target) throw new NotFoundError("Workspace member not found");
  if (target.role === "owner") {
    throw new ForbiddenError("The workspace owner cannot be removed");
  }
  await requireCanManageMember(actorId, workspaceId, target.role);
  const eventIds = await prisma.$transaction(async (tx) => {
    await tx.workspaceMember.delete({ where: { id: memberId } });
    await tx.workspace.update({
      where: { id: workspaceId },
      data: { permissionVersion: { increment: 1 } },
    });
    const workspaceEvent = await appendSyncEvent(tx, {
      scopeKind: "workspace",
      scopeId: workspaceId,
      workspaceId,
      type: "member.removed",
      entityType: "workspace_member",
      entityId: memberId,
      actorId,
      payload: { userId: target.userId },
    });
    const userEvent = await appendSyncEvent(tx, {
      scopeKind: "user",
      scopeId: target.userId,
      type: "workspace.access.revoked",
      entityType: "workspace",
      entityId: workspaceId,
      actorId,
      payload: { workspaceId },
    });
    return [workspaceEvent.id, userEvent.id];
  });
  revokeWorkspaceRoom(target.userId, workspaceId);
  await Promise.all(eventIds.map(dispatchSyncEvent));
  await recordAuditEvent({
    actorId,
    workspaceId,
    action: "workspace.member_removed",
    targetType: "user",
    targetId: target.userId,
  });
}

export async function leaveWorkspace(userId: string, workspaceId: string): Promise<void> {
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
