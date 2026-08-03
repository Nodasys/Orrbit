#!/usr/bin/env tsx
import { BUILTIN_INSTANCE_ROLE_KEYS } from "@orrbit/shared";
/**
 * Development helper: inspect first-run installation state.
 * Usage: npm run setup:inspect
 */
import { prisma } from "../apps/api/src/lib/prisma.js";
import { wizardMeta } from "../apps/api/src/modules/installation/installation-state.js";
import { validateInstallationReady } from "../apps/api/src/modules/installation/installation-validation.js";
import { getBuiltinRoleId } from "../apps/api/src/modules/instance-admin/instance-roles.seed.js";

async function main(): Promise<void> {
  const installation = await prisma.installation.findUnique({ where: { id: "default" } });
  const users = await prisma.user.findMany({
    select: {
      id: true,
      username: true,
      email: true,
      isInstanceOwner: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  let ownerRoleExists = false;
  let ownerAssignments = 0;
  try {
    const ownerRoleId = await getBuiltinRoleId(BUILTIN_INSTANCE_ROLE_KEYS.OWNER);
    ownerRoleExists = true;
    ownerAssignments = await prisma.instanceRoleAssignment.count({
      where: { roleId: ownerRoleId },
    });
  } catch {
    ownerRoleExists = false;
  }

  const validation = installation ? await validateInstallationReady() : null;
  const completedSteps = Array.isArray(installation?.completedSteps)
    ? installation.completedSteps
    : [];
  const meta = installation ? wizardMeta(installation.state, completedSteps as never[]) : null;

  console.log("=== Orrbit installation diagnostics ===");
  console.log(
    JSON.stringify(
      {
        installation: installation
          ? {
              state: installation.state,
              currentStep: meta?.currentStep,
              completedSteps,
              administratorUserId: installation.administratorUserId,
              failureStage: installation.failureStage,
              diagnosticReference: installation.diagnosticReference,
              lockToken: installation.lockToken ? "[set]" : null,
            }
          : null,
        users: users.map((user) => ({
          id: user.id,
          username: user.username,
          email: user.email,
          isInstanceOwner: user.isInstanceOwner,
          createdAt: user.createdAt.toISOString(),
        })),
        ownerRoleExists,
        ownerRoleAssignmentCount: ownerAssignments,
        incompleteOperations: validation,
        installationSessionCount: await prisma.installationSession.count(),
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
