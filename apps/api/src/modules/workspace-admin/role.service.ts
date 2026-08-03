import type {
  CreateWorkspaceRoleInput,
  UpdateWorkspaceRoleInput,
  WorkspaceRoleDefinitionDTO,
} from "@orrbit/shared";
import { Prisma } from "@prisma/client";
import { ConflictError, NotFoundError } from "../../lib/errors.js";
import {
  requireCanGrantPermissions,
  requireWorkspaceMembership,
  requireWorkspacePermission,
} from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { recordAuditEvent } from "../settings/audit.service.js";
import { appendSyncEvent, dispatchSyncEvent } from "../sync/sync.service.js";

function toDTO(role: {
  id: string;
  workspaceId: string;
  name: string;
  color: string;
  sortOrder: number;
  permissions: Prisma.JsonValue;
  createdAt: Date;
  updatedAt: Date;
  _count: { members: number };
}): WorkspaceRoleDefinitionDTO {
  return {
    id: role.id,
    workspaceId: role.workspaceId,
    name: role.name,
    color: role.color,
    sortOrder: role.sortOrder,
    permissions: role.permissions as Record<string, boolean>,
    memberCount: role._count.members,
    createdAt: role.createdAt.toISOString(),
    updatedAt: role.updatedAt.toISOString(),
  };
}

async function requireRole(workspaceId: string, roleId: string) {
  const role = await prisma.workspaceRoleDefinition.findFirst({
    where: { id: roleId, workspaceId },
    include: { _count: { select: { members: true } } },
  });
  if (!role) throw new NotFoundError("Custom role not found");
  return role;
}

export async function listRoles(userId: string, workspaceId: string) {
  await requireWorkspaceMembership(userId, workspaceId);
  const roles = await prisma.workspaceRoleDefinition.findMany({
    where: { workspaceId },
    include: { _count: { select: { members: true } } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return roles.map(toDTO);
}

export async function createRole(
  actorId: string,
  workspaceId: string,
  input: CreateWorkspaceRoleInput,
) {
  await requireWorkspacePermission(actorId, workspaceId, "roles.manage");
  await requireCanGrantPermissions(actorId, workspaceId, input.permissions);
  try {
    const { role, eventId } = await prisma.$transaction(async (tx) => {
      const role = await tx.workspaceRoleDefinition.create({
        data: {
          workspaceId,
          name: input.name,
          color: input.color,
          sortOrder: input.sortOrder,
          permissions: input.permissions,
        },
        include: { _count: { select: { members: true } } },
      });
      await tx.workspace.update({
        where: { id: workspaceId },
        data: { permissionVersion: { increment: 1 } },
      });
      const event = await appendSyncEvent(tx, {
        scopeKind: "workspace",
        scopeId: workspaceId,
        workspaceId,
        type: "role.created",
        entityType: "workspace_role",
        entityId: role.id,
        actorId,
        payload: {},
      });
      return { role, eventId: event.id };
    });
    await dispatchSyncEvent(eventId);
    await recordAuditEvent({
      actorId,
      workspaceId,
      action: "workspace.role_created",
      targetType: "workspace_role",
      targetId: role.id,
      metadata: { name: role.name },
    });
    return toDTO(role);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("A role with this name already exists");
    }
    throw error;
  }
}

export async function updateRole(
  actorId: string,
  workspaceId: string,
  roleId: string,
  input: UpdateWorkspaceRoleInput,
) {
  await requireWorkspacePermission(actorId, workspaceId, "roles.manage");
  if (input.permissions) {
    await requireCanGrantPermissions(actorId, workspaceId, input.permissions);
  }
  await requireRole(workspaceId, roleId);
  try {
    const { role, eventId } = await prisma.$transaction(async (tx) => {
      const role = await tx.workspaceRoleDefinition.update({
        where: { id: roleId },
        data: input,
        include: { _count: { select: { members: true } } },
      });
      await tx.workspace.update({
        where: { id: workspaceId },
        data: { permissionVersion: { increment: 1 } },
      });
      const event = await appendSyncEvent(tx, {
        scopeKind: "workspace",
        scopeId: workspaceId,
        workspaceId,
        type: "role.updated",
        entityType: "workspace_role",
        entityId: roleId,
        actorId,
        payload: {},
      });
      return { role, eventId: event.id };
    });
    await dispatchSyncEvent(eventId);
    await recordAuditEvent({
      actorId,
      workspaceId,
      action: "workspace.role_updated",
      targetType: "workspace_role",
      targetId: role.id,
      metadata: { fields: Object.keys(input) },
    });
    return toDTO(role);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("A role with this name already exists");
    }
    throw error;
  }
}

export async function deleteRole(
  actorId: string,
  workspaceId: string,
  roleId: string,
): Promise<void> {
  await requireWorkspacePermission(actorId, workspaceId, "roles.manage");
  const role = await requireRole(workspaceId, roleId);
  const eventId = await prisma.$transaction(async (tx) => {
    await tx.workspaceRoleDefinition.delete({ where: { id: roleId } });
    await tx.workspace.update({
      where: { id: workspaceId },
      data: { permissionVersion: { increment: 1 } },
    });
    return (
      await appendSyncEvent(tx, {
        scopeKind: "workspace",
        scopeId: workspaceId,
        workspaceId,
        type: "role.deleted",
        entityType: "workspace_role",
        entityId: roleId,
        actorId,
        payload: {},
      })
    ).id;
  });
  await dispatchSyncEvent(eventId);
  await recordAuditEvent({
    actorId,
    workspaceId,
    action: "workspace.role_deleted",
    targetType: "workspace_role",
    targetId: roleId,
    metadata: { name: role.name, unassignedMembers: role._count.members },
  });
}
