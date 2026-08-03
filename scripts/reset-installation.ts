#!/usr/bin/env tsx
/**
 * Development helper: reset incomplete first-run installation state.
 *
 * Usage:
 *   npm run setup:reset
 *   npm run setup:reset -- --remove-setup-users
 *
 * By default this clears installation progress only.
 * Pass --remove-setup-users to delete users created without a completed installation
 * (non-owner accounts and orphaned setup owners).
 *
 * Refuses to run in production unless --force is supplied.
 */
import { prisma } from "../apps/api/src/lib/prisma.js";

async function main(): Promise<void> {
  const force = process.argv.includes("--force");
  const removeSetupUsers = process.argv.includes("--remove-setup-users");

  if (!force && process.env.NODE_ENV === "production") {
    console.error("Refusing to reset installation in production without --force");
    process.exit(1);
  }

  const installation = await prisma.installation.findUnique({ where: { id: "default" } });
  const installationIncomplete = installation?.state !== "completed";

  console.log("Resetting Orrbit installation state…");

  await prisma.installationSession.deleteMany({});
  await prisma.installation.updateMany({
    data: {
      state: "not_started",
      completedSteps: [],
      selectedLanguage: null,
      administratorUserId: null,
      instanceConfig: null,
      storageConfig: null,
      networkConfig: null,
      startupConfig: null,
      backupConfig: null,
      validationProgress: null,
      failureStage: null,
      diagnosticReference: null,
      installedVersion: null,
      lockToken: null,
      lockExpiresAt: null,
      completedAt: null,
    },
  });

  const owners = await prisma.user.findMany({
    where: { isInstanceOwner: true },
    select: { id: true },
  });
  if (owners.length > 0) {
    await prisma.user.updateMany({
      where: { isInstanceOwner: true },
      data: { isInstanceOwner: false },
    });
    console.log(`Cleared instance owner flag on ${owners.length} account(s).`);
  }

  if (removeSetupUsers && installationIncomplete) {
    const ownerIds = new Set(owners.map((owner) => owner.id));
    const removableUsers = await prisma.user.findMany({
      where: {
        OR: [{ isInstanceOwner: false }, { id: { in: [...ownerIds] } }],
      },
      select: { id: true, username: true, email: true },
    });

    for (const user of removableUsers) {
      await prisma.instanceRoleAssignment.deleteMany({ where: { userId: user.id } });
      await prisma.userSession.deleteMany({ where: { userId: user.id } });
      await prisma.user.delete({ where: { id: user.id } });
      console.log(`Removed setup user ${user.username} (${user.email}).`);
    }
  } else if (removeSetupUsers) {
    console.log("Skipped user deletion because installation is already completed.");
  }

  console.log("Installation reset complete. Restart the app to see the setup wizard.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
