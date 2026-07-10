import type {
  AddWorkspaceMemberInput,
  MemberListQuery,
  UpdateWorkspaceMemberInput,
  WorkspaceMemberDTO,
} from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../lib/errors.js";
import {
  requireWorkspaceMembership,
  requireWorkspacePermission,
} from "../../lib/permissions.js";
import { toUserDTO } from "../../lib/mappers.js";
import { recordAuditEvent } from "../settings/audit.service.js";

function toDTO(member: {
  id: string;
  role: "owner" | "admin" | "member";
  customRoleId: string | null;
  createdAt: Date;
  updatedAt: Date;
  user: Parameters<typeof toUserDTO>[0];
}): WorkspaceMemberDTO {
  return {
    id: member.id,
    role: member.role,
    customRoleId: member.customRoleId,
    user: toUserDTO(member.user),
    createdAt: member.createdAt.toISOString(),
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
      role: query.role,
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
    members: page.map(toDTO),
    nextCursor: hasMore ? page.at(-1)?.id ?? null : null,
  };
}

export async function addMember(
  actorId: string,
  workspaceId: string,
  input: AddWorkspaceMemberInput,
): Promise<WorkspaceMemberDTO> {
  await requireWorkspacePermission(actorId, workspaceId, "members.manage");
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
  return toDTO(member);
}

export async function updateMember(
  actorId: string,
  workspaceId: string,
  memberId: string,
  input: UpdateWorkspaceMemberInput,
): Promise<WorkspaceMemberDTO> {
  await requireWorkspacePermission(actorId, workspaceId, "members.manage");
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
  return toDTO(member);
}

export async function removeMember(
  actorId: string,
  workspaceId: string,
  memberId: string,
): Promise<void> {
  await requireWorkspacePermission(actorId, workspaceId, "members.manage");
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
