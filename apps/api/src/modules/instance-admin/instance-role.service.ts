import type { InstanceRoleDTO } from "@orrbit/shared";
import {
  BUILTIN_INSTANCE_ROLE_KEYS,
  canAssignRole,
  INSTANCE_PERMISSIONS,
  type InstancePermission,
} from "@orrbit/shared";
import { ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import {
  assertCanManageRole,
  canManageUser,
  hasPermission,
  loadInstanceAuthSubject,
} from "../../lib/instance-authorization.js";
import { prisma } from "../../lib/prisma.js";
import { isPrismaUniqueViolation, mapPrismaUniqueViolation } from "../../lib/prisma-errors.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { enabledPermissions, permissionsFromJson } from "./instance-roles.seed.js";

const CUSTOM_ROLE_BASE_POSITION = 200;

function toRoleDTO(role: {
  id: string;
  builtInKey: string | null;
  name: string;
  description: string | null;
  color: string;
  position: number;
  permissions: unknown;
  isBuiltIn: boolean;
  isManaged: boolean;
  createdAt: Date;
  updatedAt: Date;
  _count?: { assignments: number };
}): InstanceRoleDTO {
  return {
    id: role.id,
    builtInKey: role.builtInKey,
    name: role.name,
    description: role.description,
    color: role.color,
    position: role.position,
    permissions: permissionsFromJson(role.permissions),
    isBuiltIn: role.isBuiltIn,
    isManaged: role.isManaged,
    memberCount: role._count?.assignments ?? 0,
    createdAt: role.createdAt.toISOString(),
    updatedAt: role.updatedAt.toISOString(),
  };
}

function toRoleSnapshot(role: {
  id: string;
  builtInKey: string | null;
  name: string;
  position: number;
  permissions: unknown;
  isBuiltIn: boolean;
  isManaged: boolean;
}) {
  return {
    id: role.id,
    builtInKey: role.builtInKey,
    name: role.name,
    position: role.position,
    permissions: permissionsFromJson(role.permissions),
    isBuiltIn: role.isBuiltIn,
    isManaged: role.isManaged,
  };
}

function resolvePermissions(
  subject: Awaited<ReturnType<typeof loadInstanceAuthSubject>>,
): Record<string, boolean> {
  if (subject.isInstanceOwner) {
    return Object.fromEntries(
      Object.values(INSTANCE_PERMISSIONS).map((permission) => [permission, true]),
    );
  }
  const merged: Record<string, boolean> = {};
  for (const role of subject.roles) Object.assign(merged, role.permissions);
  Object.assign(merged, subject.instancePermissionOverrides ?? {});
  return merged;
}

export async function fetchInstanceRoles(): Promise<InstanceRoleDTO[]> {
  const roles = await prisma.instanceRole.findMany({
    orderBy: { position: "desc" },
    include: { _count: { select: { assignments: true } } },
  });
  return roles.map(toRoleDTO);
}

export async function listInstanceRoles(actorId: string): Promise<InstanceRoleDTO[]> {
  const actor = await loadInstanceAuthSubject(actorId);
  if (!hasPermission(actor, INSTANCE_PERMISSIONS.VIEW_ROLES)) {
    throw new ForbiddenError("Insufficient permissions");
  }
  return fetchInstanceRoles();
}

export async function createInstanceRole(
  actorId: string,
  input: {
    name: string;
    description?: string;
    color?: string;
    permissions?: Record<string, boolean>;
  },
): Promise<InstanceRoleDTO> {
  const actor = await loadInstanceAuthSubject(actorId);
  if (!hasPermission(actor, INSTANCE_PERMISSIONS.CREATE_ROLES)) {
    throw new ForbiddenError("Insufficient permissions");
  }
  if (input.permissions) {
    for (const [permission, enabled] of Object.entries(input.permissions)) {
      if (enabled && !hasPermission(actor, permission as InstancePermission)) {
        throw new ForbiddenError("You cannot assign permissions you do not have");
      }
    }
  }

  const highestCustom = await prisma.instanceRole.findFirst({
    where: { isBuiltIn: false },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  const position = Math.max(
    (highestCustom?.position ?? CUSTOM_ROLE_BASE_POSITION) + 1,
    CUSTOM_ROLE_BASE_POSITION,
  );

  try {
    const created = await prisma.instanceRole.create({
      data: {
        name: input.name,
        description: input.description ?? null,
        color: input.color ?? "#64748b",
        position,
        permissions: input.permissions ?? {},
        isBuiltIn: false,
        isManaged: false,
      },
      include: { _count: { select: { assignments: true } } },
    });
    await recordSecurityAudit({
      userId: actorId,
      action: "instance.role_created",
      metadata: { roleId: created.id, name: created.name },
    });
    return toRoleDTO(created);
  } catch (error) {
    if (isPrismaUniqueViolation(error)) {
      const mapped = mapPrismaUniqueViolation(error);
      if (mapped)
        throw new ConflictError(mapped.message, { field: mapped.field, code: mapped.code });
    }
    throw error;
  }
}

export async function updateInstanceRole(
  actorId: string,
  roleId: string,
  input: Partial<{
    name: string;
    description?: string;
    color?: string;
    permissions?: Record<string, boolean>;
  }>,
): Promise<InstanceRoleDTO> {
  const role = await prisma.instanceRole.findUnique({ where: { id: roleId } });
  if (!role) throw new NotFoundError("Role not found");
  if (role.builtInKey === BUILTIN_INSTANCE_ROLE_KEYS.OWNER) {
    throw new ForbiddenError("The Owner role cannot be edited");
  }
  await assertCanManageRole(actorId, roleId);

  const actor = await loadInstanceAuthSubject(actorId);
  if (input.permissions) {
    for (const [permission, enabled] of Object.entries(input.permissions)) {
      if (enabled && !hasPermission(actor, permission as InstancePermission)) {
        throw new ForbiddenError("You cannot assign permissions you do not have");
      }
    }
  }

  try {
    const updated = await prisma.instanceRole.update({
      where: { id: roleId },
      data: {
        name: input.name,
        description: input.description,
        color: input.color,
        permissions: input.permissions,
      },
      include: { _count: { select: { assignments: true } } },
    });
    await recordSecurityAudit({
      userId: actorId,
      action: "instance.role_updated",
      metadata: { roleId },
    });
    return toRoleDTO(updated);
  } catch (error) {
    if (isPrismaUniqueViolation(error)) {
      const mapped = mapPrismaUniqueViolation(error);
      if (mapped)
        throw new ConflictError(mapped.message, { field: mapped.field, code: mapped.code });
    }
    throw error;
  }
}

export async function deleteInstanceRole(actorId: string, roleId: string): Promise<void> {
  const role = await prisma.instanceRole.findUnique({ where: { id: roleId } });
  if (!role) throw new NotFoundError("Role not found");
  if (role.isBuiltIn) throw new ForbiddenError("Built-in roles cannot be deleted");
  await assertCanManageRole(actorId, roleId);
  await prisma.instanceRoleAssignment.deleteMany({ where: { roleId } });
  await prisma.instanceRole.delete({ where: { id: roleId } });
  await recordSecurityAudit({
    userId: actorId,
    action: "instance.role_deleted",
    metadata: { roleId },
  });
}

export async function reorderInstanceRoles(
  actorId: string,
  roleIds: string[],
): Promise<InstanceRoleDTO[]> {
  const actor = await loadInstanceAuthSubject(actorId);
  if (!hasPermission(actor, INSTANCE_PERMISSIONS.MANAGE_ROLES)) {
    throw new ForbiddenError("Insufficient permissions");
  }
  let position = CUSTOM_ROLE_BASE_POSITION;
  for (const roleId of roleIds) {
    const role = await prisma.instanceRole.findUnique({ where: { id: roleId } });
    if (!role || role.isBuiltIn) continue;
    await prisma.instanceRole.update({ where: { id: roleId }, data: { position } });
    position += 1;
  }
  await recordSecurityAudit({ userId: actorId, action: "instance.roles_reordered" });
  return listInstanceRoles(actorId);
}

export async function assignRolesToUser(
  actorId: string,
  targetUserId: string,
  roleIds: string[],
): Promise<void> {
  const [actor, target] = await Promise.all([
    loadInstanceAuthSubject(actorId),
    loadInstanceAuthSubject(targetUserId),
  ]);
  if (target.isInstanceOwner)
    throw new ForbiddenError("The instance owner roles cannot be changed manually");
  if (!canManageUser(actor, target)) throw new ForbiddenError("You cannot manage this user");

  const roles = await prisma.instanceRole.findMany({ where: { id: { in: roleIds } } });
  for (const role of roles) {
    if (!canAssignRole(actor, toRoleSnapshot(role))) {
      throw new ForbiddenError(`You cannot assign the ${role.name} role`);
    }
    if (role.builtInKey === BUILTIN_INSTANCE_ROLE_KEYS.OWNER) {
      throw new ForbiddenError("The Owner role cannot be assigned manually");
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.instanceRoleAssignment.deleteMany({
      where: {
        userId: targetUserId,
        role: { builtInKey: { not: BUILTIN_INSTANCE_ROLE_KEYS.OWNER } },
      },
    });
    for (const roleId of roleIds) {
      await tx.instanceRoleAssignment.upsert({
        where: { userId_roleId: { userId: targetUserId, roleId } },
        create: { userId: targetUserId, roleId },
        update: {},
      });
    }
    const memberRole = await tx.instanceRole.findUnique({
      where: { builtInKey: BUILTIN_INSTANCE_ROLE_KEYS.MEMBER },
    });
    if (memberRole && !roleIds.includes(memberRole.id)) {
      await tx.instanceRoleAssignment.upsert({
        where: { userId_roleId: { userId: targetUserId, roleId: memberRole.id } },
        create: { userId: targetUserId, roleId: memberRole.id },
        update: {},
      });
    }
  });

  await recordSecurityAudit({
    userId: actorId,
    action: "instance.roles_assigned",
    metadata: { targetUserId, roleIds },
  });
}

export async function getMyInstancePermissions(actorId: string) {
  const subject = await loadInstanceAuthSubject(actorId);
  const roles = await fetchInstanceRoles();
  const highest = [...subject.roles].sort((a, b) => b.position - a.position)[0] ?? null;
  return {
    isInstanceOwner: subject.isInstanceOwner,
    permissions: [...enabledPermissions(resolvePermissions(subject))],
    highestRole: highest ? (roles.find((role) => role.id === highest.id) ?? null) : null,
  };
}
