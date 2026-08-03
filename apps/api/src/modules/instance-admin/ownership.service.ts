import { BUILTIN_INSTANCE_ROLE_KEYS } from "@orrbit/shared";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { loadInstanceAuthSubject } from "../../lib/instance-authorization.js";
import { verifyPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { getBuiltinRoleId } from "./instance-roles.seed.js";

export async function transferInstanceOwnership(
  actorId: string,
  input: { targetUserId: string; password: string; confirmation: string },
): Promise<void> {
  if (input.confirmation !== "TRANSFER OWNERSHIP") {
    throw new BadRequestError("Confirmation text does not match");
  }

  const actor = await prisma.user.findUniqueOrThrow({ where: { id: actorId } });
  if (!actor.isInstanceOwner)
    throw new ForbiddenError("Only the instance owner can transfer ownership");
  if (!(await verifyPassword(actor.passwordHash, input.password))) {
    throw new ForbiddenError("Password confirmation failed");
  }

  const target = await prisma.user.findFirst({
    where: { id: input.targetUserId, deletedAt: null, disabledAt: null },
  });
  if (!target) throw new NotFoundError("Target user not found or inactive");
  if (target.id === actorId) throw new BadRequestError("You already own this instance");

  const ownerRoleId = await getBuiltinRoleId(BUILTIN_INSTANCE_ROLE_KEYS.OWNER);
  const administratorRoleId = await getBuiltinRoleId(BUILTIN_INSTANCE_ROLE_KEYS.ADMINISTRATOR);

  await prisma.$transaction(async (tx) => {
    await tx.user.updateMany({
      where: { isInstanceOwner: true },
      data: { isInstanceOwner: false },
    });
    await tx.user.update({ where: { id: target.id }, data: { isInstanceOwner: true } });

    await tx.instanceRoleAssignment.deleteMany({
      where: { roleId: ownerRoleId },
    });
    await tx.instanceRoleAssignment.create({
      data: { userId: target.id, roleId: ownerRoleId },
    });

    const previousOwnerHasAdmin = await tx.instanceRoleAssignment.findUnique({
      where: { userId_roleId: { userId: actorId, roleId: administratorRoleId } },
    });
    if (!previousOwnerHasAdmin) {
      await tx.instanceRoleAssignment.upsert({
        where: { userId_roleId: { userId: actorId, roleId: administratorRoleId } },
        create: { userId: actorId, roleId: administratorRoleId },
        update: {},
      });
    }
  });

  await recordSecurityAudit({
    userId: actorId,
    action: "instance.ownership_transferred",
    metadata: { targetUserId: target.id },
  });
}

export async function assertOwnerProtected(
  userId: string,
  action: "disable" | "delete" | "strip_roles",
): Promise<void> {
  const user = await loadInstanceAuthSubject(userId);
  if (!user.isInstanceOwner) return;
  throw new ForbiddenError("The instance owner is protected until ownership is transferred");
}
