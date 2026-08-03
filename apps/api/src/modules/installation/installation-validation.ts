import type { InstallationWizardStep } from "@orrbit/shared";
import { BUILTIN_INSTANCE_ROLE_KEYS } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { getBuiltinRoleId } from "../instance-admin/instance-roles.seed.js";
import { stateIndex, WIZARD_STEP_ORDER } from "./installation-state.js";

export interface SetupValidationFailure {
  code: string;
  step: InstallationWizardStep;
  message: string;
}

const REQUIRED_WIZARD_STEPS: InstallationWizardStep[] = [
  "language",
  "administrator",
  "instance",
  "storage",
  "network",
  "startup",
  "backup",
];

export async function findUsernameTaken(
  canonicalUsername: string,
  excludeUserId?: string,
): Promise<boolean> {
  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ username: canonicalUsername }, { usernameNormalized: canonicalUsername }],
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
    },
    select: { id: true },
  });
  return Boolean(existing);
}

export async function validateInstallationReady(): Promise<SetupValidationFailure | null> {
  const row = await prisma.installation.findUnique({ where: { id: "default" } });
  if (!row) {
    return {
      code: "SETUP_VALIDATION_FAILED",
      step: "welcome",
      message: "Orrbit could not complete the final checks.",
    };
  }

  const completedSteps = Array.isArray(row.completedSteps)
    ? (row.completedSteps as InstallationWizardStep[])
    : [];

  if (!row.administratorUserId) {
    return {
      code: "SETUP_ACCOUNT_MISSING",
      step: "administrator",
      message: "Your account was not created. Return to the account step and try again.",
    };
  }

  const user = await prisma.user.findUnique({ where: { id: row.administratorUserId } });
  if (!user) {
    return {
      code: "SETUP_ACCOUNT_MISSING",
      step: "administrator",
      message: "Your account was not created. Return to the account step and try again.",
    };
  }

  if (!user.isInstanceOwner) {
    return {
      code: "SETUP_OWNER_MISSING",
      step: "administrator",
      message: "The setup account is not the instance owner.",
    };
  }

  try {
    const ownerRoleId = await getBuiltinRoleId(BUILTIN_INSTANCE_ROLE_KEYS.OWNER);
    const assignment = await prisma.instanceRoleAssignment.findFirst({
      where: { userId: user.id, roleId: ownerRoleId },
    });
    if (!assignment) {
      return {
        code: "SETUP_OWNER_ROLE_MISSING",
        step: "administrator",
        message: "The setup account is missing the Owner role.",
      };
    }
  } catch {
    return {
      code: "SETUP_OWNER_ROLE_MISSING",
      step: "administrator",
      message: "The Owner role is not configured.",
    };
  }

  const ownerCount = await prisma.user.count({ where: { isInstanceOwner: true } });
  if (ownerCount !== 1) {
    return {
      code: "SETUP_OWNER_INVALID",
      step: "administrator",
      message: "Exactly one instance owner is required.",
    };
  }

  if (!row.selectedLanguage) {
    return {
      code: "SETUP_LANGUAGE_MISSING",
      step: "language",
      message: "Language has not been configured.",
    };
  }
  if (!row.instanceConfig) {
    return {
      code: "SETUP_INSTANCE_MISSING",
      step: "instance",
      message: "Instance settings have not been saved.",
    };
  }
  if (!row.storageConfig) {
    return {
      code: "SETUP_STORAGE_MISSING",
      step: "storage",
      message: "Storage has not been configured.",
    };
  }
  if (!row.networkConfig) {
    return {
      code: "SETUP_NETWORK_MISSING",
      step: "network",
      message: "Network settings have not been saved.",
    };
  }
  if (!row.startupConfig) {
    return {
      code: "SETUP_STARTUP_MISSING",
      step: "startup",
      message: "Startup settings have not been saved.",
    };
  }
  if (!row.backupConfig) {
    return {
      code: "SETUP_BACKUP_MISSING",
      step: "backup",
      message: "Backup settings have not been saved.",
    };
  }

  for (const step of REQUIRED_WIZARD_STEPS) {
    if (!completedSteps.includes(step)) {
      return {
        code: "SETUP_STEP_INCOMPLETE",
        step,
        message: `The ${step} step has not been completed.`,
      };
    }
  }

  return null;
}

export async function reconcileInstallationState(): Promise<void> {
  const row = await prisma.installation.findUnique({ where: { id: "default" } });
  if (!row || row.state === "completed") return;

  let administratorUserId = row.administratorUserId;
  let state = row.state;
  let completedSteps = Array.isArray(row.completedSteps)
    ? ([...row.completedSteps] as InstallationWizardStep[])
    : [];

  if (administratorUserId) {
    const user = await prisma.user.findUnique({
      where: { id: administratorUserId },
      select: { id: true },
    });
    if (!user) {
      administratorUserId = null;
      completedSteps = completedSteps.filter((step) => step !== "administrator");
    }
  }

  const needsAccount = !administratorUserId;
  const pastAccount = stateIndex(state) > stateIndex("administrator_creation");

  if (needsAccount && pastAccount) {
    state = "administrator_creation";
    const administratorIndex = WIZARD_STEP_ORDER.indexOf("administrator");
    completedSteps = completedSteps.filter(
      (step) => WIZARD_STEP_ORDER.indexOf(step) <= administratorIndex && step !== "administrator",
    );
  }

  if (
    administratorUserId &&
    stateIndex(state) < stateIndex("instance_configuration") &&
    completedSteps.includes("administrator")
  ) {
    state = "instance_configuration";
  }

  const changed =
    administratorUserId !== row.administratorUserId ||
    state !== row.state ||
    JSON.stringify(completedSteps) !== JSON.stringify(row.completedSteps);

  if (changed) {
    await prisma.installation.update({
      where: { id: "default" },
      data: { administratorUserId, state, completedSteps },
    });
  }
}
