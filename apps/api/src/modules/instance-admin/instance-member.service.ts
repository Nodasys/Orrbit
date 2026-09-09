import type { InstanceMemberDTO } from "@orrbit/shared";
import {
  BUILTIN_INSTANCE_ROLE_KEYS,
  INSTANCE_PERMISSIONS,
  validateUsernameFormat,
} from "@orrbit/shared";
import { ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import {
  canManageUser,
  hasPermission,
  loadInstanceAuthSubject,
} from "../../lib/instance-authorization.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { isPrismaUniqueViolation, mapPrismaUniqueViolation } from "../../lib/prisma-errors.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { enqueueLifecycleJob } from "../lifecycle/job.service.js";
import { fetchInstanceRoles } from "./instance-role.service.js";
import { assignBuiltinRole } from "./instance-roles.seed.js";

async function assertNoOwnedWorkspaces(userId: string): Promise<void> {
  const owned = await prisma.workspace.count({
    where: {
      ownerId: userId,
      lifecycleState: { in: ["active", "deletion_pending", "deleting"] },
    },
  });
  if (owned > 0) {
    throw new ConflictError(
      "Transfer or delete owned workspaces before changing this account state",
    );
  }
}

export async function listInstanceMembers(
  actorId: string,
  query?: string,
): Promise<InstanceMemberDTO[]> {
  const actor = await loadInstanceAuthSubject(actorId);
  if (!hasPermission(actor, INSTANCE_PERMISSIONS.VIEW_USERS)) {
    throw new ForbiddenError("Insufficient permissions");
  }
  const roles = await fetchInstanceRoles();
  const users = await prisma.user.findMany({
    where: {
      deletedAt: null,
      ...(query
        ? {
            OR: [
              { username: { contains: query, mode: "insensitive" } },
              { displayName: { contains: query, mode: "insensitive" } },
              { email: { contains: query.toLowerCase(), mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include: { instanceRoleAssignments: { include: { role: true } } },
    orderBy: { createdAt: "asc" },
  });

  return users.map((user) => {
    const assignedRoles = user.instanceRoleAssignments.map((assignment) => {
      const role = roles.find((item) => item.id === assignment.roleId);
      return role!;
    });
    const highestRole =
      assignedRoles.sort((a, b) => b.position - a.position)[0] ??
      roles.find((role) => role.builtInKey === BUILTIN_INSTANCE_ROLE_KEYS.MEMBER) ??
      null;
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      email: user.email,
      avatarUrl: user.avatarUrl,
      isInstanceOwner: user.isInstanceOwner,
      disabledAt: user.disabledAt?.toISOString() ?? null,
      accountState: user.accountState,
      lastSeenAt: user.lastSeenAt?.toISOString() ?? null,
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      roles: assignedRoles,
      highestRole,
      createdAt: user.createdAt.toISOString(),
    };
  });
}

export async function disableInstanceMember(actorId: string, targetUserId: string): Promise<void> {
  const [actor, target] = await Promise.all([
    loadInstanceAuthSubject(actorId),
    loadInstanceAuthSubject(targetUserId),
  ]);
  if (target.isInstanceOwner) throw new ForbiddenError("The instance owner cannot be disabled");
  if (!canManageUser(actor, target) || !hasPermission(actor, INSTANCE_PERMISSIONS.DISABLE_USERS)) {
    throw new ForbiddenError("You cannot disable this user");
  }
  await assertNoOwnedWorkspaces(targetUserId);
  const now = new Date();
  await prisma.$transaction([
    prisma.user.update({
      where: { id: targetUserId },
      data: { disabledAt: now, accountState: "disabled" },
    }),
    prisma.refreshToken.updateMany({
      where: { userId: targetUserId, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.userSession.updateMany({
      where: { userId: targetUserId, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);
  await recordSecurityAudit({
    userId: actorId,
    action: "instance.member_disabled",
    metadata: { targetUserId },
  });
  const { disconnectUserSockets } = await import("../../websocket/emitter.js");
  await disconnectUserSockets(targetUserId, "account_disabled");
}

export async function restoreInstanceMember(actorId: string, targetUserId: string): Promise<void> {
  const [actor, target] = await Promise.all([
    loadInstanceAuthSubject(actorId),
    loadInstanceAuthSubject(targetUserId),
  ]);
  if (!canManageUser(actor, target) || !hasPermission(actor, INSTANCE_PERMISSIONS.DISABLE_USERS)) {
    throw new ForbiddenError("You cannot restore this user");
  }
  await prisma.user.update({
    where: { id: targetUserId },
    data: { disabledAt: null, accountState: "active" },
  });
  await recordSecurityAudit({
    userId: actorId,
    action: "instance.member_restored",
    metadata: { targetUserId },
  });
}

export async function approveInstanceMember(actorId: string, targetUserId: string): Promise<void> {
  const actor = await loadInstanceAuthSubject(actorId);
  if (!hasPermission(actor, INSTANCE_PERMISSIONS.MANAGE_USERS)) {
    throw new ForbiddenError("You cannot approve accounts");
  }
  const target = await prisma.user.findUnique({ where: { id: targetUserId } });
  if (!target || target.accountState !== "pending_approval") {
    throw new ForbiddenError("This account is not waiting for approval");
  }
  await prisma.user.update({
    where: { id: targetUserId },
    data: { accountState: "active" },
  });
  await recordSecurityAudit({
    userId: actorId,
    action: "instance.member_approved",
    metadata: { targetUserId },
  });
}

export async function getRegistrationPolicy(actorId: string) {
  const actor = await loadInstanceAuthSubject(actorId);
  if (!hasPermission(actor, INSTANCE_PERMISSIONS.MANAGE_USERS)) {
    throw new ForbiddenError("You cannot manage registration");
  }
  const installation = await prisma.installation.findUnique({
    where: { id: "default" },
    select: { registrationPolicy: true },
  });
  return installation?.registrationPolicy ?? "open";
}

export async function setRegistrationPolicy(
  actorId: string,
  policy: "open" | "invitation_only" | "approval_required" | "disabled",
): Promise<void> {
  await getRegistrationPolicy(actorId);
  await prisma.installation.update({
    where: { id: "default" },
    data: { registrationPolicy: policy },
  });
  await recordSecurityAudit({
    userId: actorId,
    action: "instance.registration_policy_changed",
    metadata: { policy },
  });
}

export async function deleteInstanceMember(
  actorId: string,
  targetUserId: string,
  input: { password: string; confirmation: string },
): Promise<void> {
  const [actor, target] = await Promise.all([
    loadInstanceAuthSubject(actorId),
    loadInstanceAuthSubject(targetUserId),
  ]);
  if (target.isInstanceOwner) throw new ForbiddenError("The instance owner cannot be deleted");
  if (!canManageUser(actor, target) || !hasPermission(actor, INSTANCE_PERMISSIONS.DELETE_USERS)) {
    throw new ForbiddenError("You cannot delete this user");
  }
  const [actorRow, targetRow] = await Promise.all([
    prisma.user.findUnique({ where: { id: actorId } }),
    prisma.user.findUnique({ where: { id: targetUserId } }),
  ]);
  if (!actorRow || !(await verifyPassword(actorRow.passwordHash, input.password))) {
    throw new ForbiddenError("Operator reauthentication failed");
  }
  if (!targetRow || input.confirmation !== `DELETE ${targetRow.username}`) {
    throw new ForbiddenError(`Type DELETE ${targetRow?.username ?? "username"} to confirm`);
  }
  if (targetRow.accountState !== "active") {
    throw new ConflictError("Only an active account can enter pending deletion");
  }
  await assertNoOwnedWorkspaces(targetUserId);
  const now = new Date();
  const scheduledAt = new Date(now.getTime() + 7 * 86_400_000);
  const job = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: targetUserId },
      data: {
        accountState: "deletion_pending",
        deletionRequestedAt: now,
        deletionScheduledAt: scheduledAt,
      },
    });
    await tx.refreshToken.updateMany({
      where: { userId: targetUserId, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.userSession.updateMany({
      where: { userId: targetUserId, revokedAt: null },
      data: { revokedAt: now },
    });
    return enqueueLifecycleJob(
      {
        type: "account_deletion",
        targetType: "user",
        targetId: targetUserId,
        requestedById: actorId,
        idempotencyKey: `operator-account-deletion:${targetUserId}:${now.toISOString()}`,
        phase: "validate",
        runAfter: scheduledAt,
      },
      tx,
    );
  });
  await recordSecurityAudit({
    userId: actorId,
    action: "instance.member_deletion_requested",
    metadata: { targetUserId, jobId: job.id, scheduledAt: scheduledAt.toISOString() },
  });
}

export async function createInstanceMember(
  actorId: string,
  input: {
    username: string;
    displayName: string;
    email: string;
    password: string;
    roleIds?: string[];
  },
): Promise<InstanceMemberDTO> {
  const actor = await loadInstanceAuthSubject(actorId);
  if (!hasPermission(actor, INSTANCE_PERMISSIONS.CREATE_USERS)) {
    throw new ForbiddenError("Insufficient permissions");
  }

  const validation = validateUsernameFormat(input.username);
  if (!validation.valid || !validation.canonicalUsername) {
    throw new ConflictError("Invalid username", {
      field: "username",
      code: validation.reason ?? "INVALID_USERNAME",
    });
  }

  try {
    const user = await prisma.user.create({
      data: {
        username: validation.canonicalUsername,
        usernameNormalized: validation.canonicalUsername,
        displayName: input.displayName,
        email: input.email.toLowerCase(),
        passwordHash: await hashPassword(input.password),
        emailVerified: true,
        emailVerifiedAt: new Date(),
      },
    });
    await assignBuiltinRole(user.id, BUILTIN_INSTANCE_ROLE_KEYS.MEMBER);
    if (input.roleIds?.length) {
      const { assignRolesToUser } = await import("./instance-role.service.js");
      await assignRolesToUser(actorId, user.id, input.roleIds);
    }
    const [member] = await listInstanceMembers(actorId, user.username);
    if (!member) throw new NotFoundError("Created user not found");
    return member;
  } catch (error) {
    if (isPrismaUniqueViolation(error)) {
      const mapped = mapPrismaUniqueViolation(error);
      if (mapped)
        throw new ConflictError(mapped.message, { field: mapped.field, code: mapped.code });
    }
    throw error;
  }
}

export async function getInstanceMember(
  actorId: string,
  memberId: string,
): Promise<InstanceMemberDTO> {
  const members = await listInstanceMembers(actorId);
  const member = members.find((item) => item.id === memberId);
  if (!member) throw new NotFoundError("Member not found");
  return member;
}
