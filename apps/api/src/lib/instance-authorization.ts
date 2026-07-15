import type { FastifyReply, FastifyRequest } from "fastify";
import {
  canManageRole,
  canManageUser,
  getHighestRole,
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
  resolveEffectivePermissions,
  type InstanceAuthSubject,
  type InstanceRoleSnapshot,
} from "@orrbit/shared";
import { ForbiddenError, UnauthorizedError } from "../lib/errors.js";
import { requireUser } from "../middlewares/authenticate.js";
import { prisma } from "../lib/prisma.js";
import { permissionsFromJson } from "../modules/instance-admin/instance-roles.seed.js";

function toRoleSnapshot(role: {
  id: string;
  builtInKey: string | null;
  name: string;
  position: number;
  permissions: unknown;
  isBuiltIn: boolean;
  isManaged: boolean;
}): InstanceRoleSnapshot {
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

export async function loadInstanceAuthSubject(userId: string): Promise<InstanceAuthSubject> {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
    include: {
      instanceRoleAssignments: {
        include: { role: true },
      },
    },
  });
  if (!user) throw new UnauthorizedError("User not found");

  return {
    id: user.id,
    isInstanceOwner: user.isInstanceOwner,
    disabledAt: user.disabledAt,
    deletedAt: user.deletedAt,
    instancePermissionOverrides: permissionsFromJson(user.instancePermissionOverrides),
    roles: user.instanceRoleAssignments.map((assignment) => toRoleSnapshot(assignment.role)),
  };
}

export async function requireInstancePermission(
  request: FastifyRequest,
  permission: string,
): Promise<InstanceAuthSubject> {
  const authUser = requireUser(request);
  const subject = await loadInstanceAuthSubject(authUser.id);
  if (subject.disabledAt) throw new ForbiddenError("Account is disabled");
  if (!hasPermission(subject, permission)) throw new ForbiddenError("Insufficient permissions");
  return subject;
}

export async function requireAnyInstancePermission(
  request: FastifyRequest,
  permissions: readonly string[],
): Promise<InstanceAuthSubject> {
  const authUser = requireUser(request);
  const subject = await loadInstanceAuthSubject(authUser.id);
  if (subject.disabledAt) throw new ForbiddenError("Account is disabled");
  if (!hasAnyPermission(subject, permissions)) throw new ForbiddenError("Insufficient permissions");
  return subject;
}

export async function requireInstanceOwner(request: FastifyRequest): Promise<InstanceAuthSubject> {
  const authUser = requireUser(request);
  const subject = await loadInstanceAuthSubject(authUser.id);
  if (!subject.isInstanceOwner) throw new ForbiddenError("Instance owner required");
  return subject;
}

export async function assertCanManageUser(actorId: string, targetUserId: string): Promise<void> {
  const [actor, target] = await Promise.all([
    loadInstanceAuthSubject(actorId),
    loadInstanceAuthSubject(targetUserId),
  ]);
  if (!canManageUser(actor, target)) {
    throw new ForbiddenError("You cannot manage this user");
  }
}

export async function assertCanManageRole(actorId: string, roleId: string): Promise<void> {
  const actor = await loadInstanceAuthSubject(actorId);
  const role = await prisma.instanceRole.findUnique({ where: { id: roleId } });
  if (!role) throw new ForbiddenError("Role not found");
  if (!canManageRole(actor, toRoleSnapshot(role))) {
    throw new ForbiddenError("You cannot manage this role");
  }
}

export {
  canManageRole,
  canManageUser,
  getHighestRole,
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
  resolveEffectivePermissions,
};

export type { InstanceAuthSubject, InstanceRoleSnapshot };

export function sendForbidden(_request: FastifyRequest, reply: FastifyReply): void {
  reply.status(403).send({ error: { code: "FORBIDDEN", message: "Forbidden" } });
}
