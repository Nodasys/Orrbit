import { randomUUID } from "node:crypto";
import type {
  InstallationAdministratorResultDTO,
  InstallationCompleteDTO,
  InstallationProgressDTO,
  InstallationReviewDTO,
  InstallationStatusDTO,
  InstallationWizardStep,
} from "@orrbit/shared";
import {
  BUILTIN_INSTANCE_ROLE_KEYS,
  installationAccountSchema,
  installationBackupSchema,
  installationInstanceSchema,
  installationLanguageSchema,
  installationNetworkSchema,
  installationResetSchema,
  installationStartupSchema,
  installationStorageSchema,
  validateUsernameFormat,
} from "@orrbit/shared";
import { Prisma } from "@prisma/client";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
} from "../../lib/errors.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { isPrismaUniqueViolation, mapPrismaUniqueViolation } from "../../lib/prisma-errors.js";
import { enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { getInstalledVersion } from "../../lib/version.js";
import * as authService from "../auth/auth.service.js";
import { getBuiltinRoleId } from "../instance-admin/instance-roles.seed.js";
import { getSystemHealth } from "../system/system.service.js";
import {
  applyBackupConfig,
  applyInstancePreferences,
  applyStartupConfig,
  readBackupSchedule,
  runTestBackup,
} from "./installation-apply.js";
import { logInstallation } from "./installation-audit.js";
import {
  applyNetworkConfig,
  getNetworkOptions,
  testNetwork,
  verifyNetworkConfig,
} from "./installation-network.js";
import {
  createInstallationSession,
  invalidateInstallationSessions,
  validateInstallationSession,
} from "./installation-session.js";
import { previousWizardState, stateIndex, wizardMeta } from "./installation-state.js";
import {
  applyStorageConfig,
  listStorageOptions,
  storageLabel,
  testStorage,
  verifyStorageAccessible,
} from "./installation-storage.js";
import {
  findUsernameTaken,
  reconcileInstallationState,
  validateInstallationReady,
} from "./installation-validation.js";

const DEFAULT_INSTANCE = {
  instanceName: "My Orrbit",
  description: "",
  organizationName: "",
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  dateFormat: "DMY" as const,
  timeFormat: "24h" as const,
};

async function getOrCreateInstallation() {
  let row = await prisma.installation.findUnique({ where: { id: "default" } });
  if (!row) {
    row = await prisma.installation.create({ data: { id: "default" } });
  }
  return row;
}

function parseCompletedSteps(raw: unknown): InstallationWizardStep[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((step): step is InstallationWizardStep => typeof step === "string");
}

function appendCompleted(
  steps: InstallationWizardStep[],
  step: InstallationWizardStep,
): InstallationWizardStep[] {
  return steps.includes(step) ? steps : [...steps, step];
}

export async function isInstallationConfigured(): Promise<boolean> {
  const row = await getOrCreateInstallation();
  return row.state === "completed";
}

export async function getInstallationStatus(): Promise<InstallationStatusDTO> {
  await reconcileInstallationState();
  const row = await getOrCreateInstallation();
  const completedSteps = parseCompletedSteps(row.completedSteps);
  const meta = wizardMeta(row.state, completedSteps);
  return {
    configured: row.state === "completed",
    state: row.state,
    currentStep: meta.currentStep,
    completedSteps,
    totalSteps: meta.totalSteps,
    stepIndex: meta.stepIndex,
    canAccessApplication: row.state === "completed",
  };
}

export async function getInstallationProgress(): Promise<InstallationProgressDTO> {
  const row = await getOrCreateInstallation();
  const completedSteps = parseCompletedSteps(row.completedSteps);
  const meta = wizardMeta(row.state, completedSteps);
  const validation = (row.validationProgress ?? {}) as {
    stage?: string;
    message?: string;
    failureCode?: string;
    correctionStep?: InstallationProgressDTO["correctionStep"];
    retryable?: boolean;
  };
  return {
    state: row.state,
    currentStep: meta.currentStep,
    completedSteps,
    validationStage: (validation.stage as InstallationProgressDTO["validationStage"]) ?? null,
    validationMessage: validation.message ?? null,
    failureStage: row.failureStage,
    failureCode: validation.failureCode ?? null,
    correctionStep: validation.correctionStep ?? null,
    retryable: validation.retryable ?? row.state === "failed",
    diagnosticReference: row.diagnosticReference,
  };
}

export async function startInstallation(): Promise<InstallationStatusDTO> {
  const row = await getOrCreateInstallation();
  if (row.state === "completed") throw new BadRequestError("Orrbit is already configured");
  await prisma.installation.update({
    where: { id: "default" },
    data: { state: "language_selection", failureStage: null, diagnosticReference: null },
  });
  await logInstallation("installation.started");
  return getInstallationStatus();
}

export async function saveLanguage(input: unknown): Promise<InstallationStatusDTO> {
  const body = installationLanguageSchema.parse(input);
  const row = await getOrCreateInstallation();
  if (row.state !== "not_started" && row.state !== "language_selection") {
    throw new BadRequestError("Language cannot be saved at this step");
  }
  const completedSteps = appendCompleted(parseCompletedSteps(row.completedSteps), "language");
  await prisma.installation.update({
    where: { id: "default" },
    data: { selectedLanguage: body.language, state: "administrator_creation", completedSteps },
  });
  await logInstallation("installation.language_selected", { language: body.language });
  return getInstallationStatus();
}

export async function goBackInstallation(userId?: string): Promise<InstallationStatusDTO> {
  await reconcileInstallationState();
  const row = await getOrCreateInstallation();

  if (row.state === "completed" || row.state === "installation_validation") {
    throw new BadRequestError("Cannot go back at this step");
  }

  const previousState = previousWizardState(row.state);
  if (!previousState) {
    throw new BadRequestError("Cannot go back at this step");
  }

  if (stateIndex(row.state) >= stateIndex("instance_configuration") && row.administratorUserId) {
    if (!userId || row.administratorUserId !== userId) {
      throw new ForbiddenError("Installation session required");
    }
  }

  await prisma.installation.update({
    where: { id: "default" },
    data: {
      state: previousState,
      failureStage: null,
      diagnosticReference: null,
    },
  });
  await logInstallation("installation.step_back", { from: row.state, to: previousState });
  return getInstallationStatus();
}

export async function createInitialAdministrator(
  input: unknown,
  metadata: authService.SessionMetadata,
  installationToken?: string,
): Promise<InstallationAdministratorResultDTO> {
  await enforceRateLimit(
    rateLimitKey("installation-admin", metadata.ipAddress ?? "unknown"),
    5,
    3600,
  );
  const body = installationAccountSchema.parse(input);
  await reconcileInstallationState();
  let row = await getOrCreateInstallation();

  const validation = validateUsernameFormat(body.username);
  if (!validation.valid || !validation.canonicalUsername) {
    throw new ConflictError(
      "Usernames can only contain lowercase letters, numbers, and single underscores.",
      {
        field: "username",
        code: validation.reason ?? "INVALID_USERNAME",
      },
    );
  }
  const canonicalUsername = validation.canonicalUsername;
  const email = body.email.toLowerCase();

  if (row.administratorUserId) {
    const existing = await prisma.user.findUnique({ where: { id: row.administratorUserId } });
    if (existing) {
      const completedSteps = parseCompletedSteps(row.completedSteps);
      if (completedSteps.includes("administrator") || row.state !== "administrator_creation") {
        const session = await validateInstallationSession(installationToken);
        const sessionOk = session?.userId === existing.id;
        const passwordOk =
          existing.email === email && (await verifyPassword(existing.passwordHash, body.password));
        if (!sessionOk && !passwordOk) {
          throw new UnauthorizedError(
            "An administrator already exists. Sign in with that account to continue setup.",
          );
        }
        const tokens = await authService.issueBootstrapTokens(existing.id, metadata);
        const installationSessionToken = await createInstallationSession(existing.id);
        return {
          user: {
            id: existing.id,
            email: existing.email,
            displayName: existing.displayName,
            username: existing.username,
          },
          tokens,
          installationSessionToken,
        };
      }
    } else {
      await prisma.installation.update({
        where: { id: "default" },
        data: { administratorUserId: null, state: "administrator_creation" },
      });
      row = await getOrCreateInstallation();
    }
  }

  if (row.state !== "administrator_creation" && !row.administratorUserId) {
    throw new BadRequestError("Account cannot be created at this step");
  }

  const existingOwner = await prisma.user.findFirst({ where: { isInstanceOwner: true } });
  if (existingOwner && existingOwner.id !== row.administratorUserId) {
    throw new ConflictError("An instance owner already exists.", { code: "OWNER_ALREADY_EXISTS" });
  }

  const emailTaken = await prisma.user.findUnique({ where: { email } });
  if (emailTaken && emailTaken.id !== row.administratorUserId) {
    throw new ConflictError("This email address is already in use.", {
      field: "email",
      code: "EMAIL_ALREADY_USED",
    });
  }

  if (await findUsernameTaken(canonicalUsername, row.administratorUserId ?? undefined)) {
    throw new ConflictError("This username is already in use.", {
      field: "username",
      code: "USERNAME_ALREADY_USED",
    });
  }

  let userId: string;
  try {
    userId = await prisma.$transaction(async (tx) => {
      const ownerRoleId = await getBuiltinRoleId(BUILTIN_INSTANCE_ROLE_KEYS.OWNER);

      const created = await tx.user.create({
        data: {
          email,
          username: canonicalUsername,
          usernameNormalized: canonicalUsername,
          displayName: body.displayName,
          passwordHash: await hashPassword(body.password),
          emailVerified: true,
          emailVerifiedAt: new Date(),
          isInstanceOwner: true,
        },
      });

      await tx.instanceRoleAssignment.create({
        data: { userId: created.id, roleId: ownerRoleId },
      });

      const completedSteps = appendCompleted(
        parseCompletedSteps(row.completedSteps),
        "administrator",
      );
      await tx.installation.update({
        where: { id: "default" },
        data: {
          administratorUserId: created.id,
          state: "instance_configuration",
          completedSteps,
        },
      });

      return created.id;
    });
  } catch (error) {
    if (isPrismaUniqueViolation(error)) {
      const mapped = mapPrismaUniqueViolation(error);
      if (mapped)
        throw new ConflictError(mapped.message, { field: mapped.field, code: mapped.code });
    }
    throw error;
  }

  await recordSecurityAudit({
    userId,
    action: "installation.account_created",
    ipAddress: metadata.ipAddress,
    userAgent: metadata.userAgent,
  });
  await logInstallation("installation.account_created", { userId });

  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const tokens = await authService.issueBootstrapTokens(userId, metadata);
  const installationSessionToken = await createInstallationSession(userId);
  await logInstallation("installation.account_ready", { userId });

  return {
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      username: user.username,
    },
    tokens,
    installationSessionToken,
  };
}

async function assertInstallationIncomplete(): Promise<void> {
  const row = await getOrCreateInstallation();
  if (row.state === "completed") throw new ForbiddenError("Orrbit is already configured");
}

async function assertInstallationAccess(userId?: string): Promise<void> {
  await assertInstallationIncomplete();
  const row = await getOrCreateInstallation();
  const requiresAdminSession = stateIndex(row.state) >= stateIndex("instance_configuration");
  if (!requiresAdminSession) return;
  if (!row.administratorUserId) {
    throw new BadRequestError(
      "Your account was not created. Return to the account step and try again.",
      {
        code: "SETUP_ACCOUNT_MISSING",
        step: "administrator",
      },
    );
  }
  if (!userId || row.administratorUserId !== userId) {
    throw new ForbiddenError("Installation session required");
  }
}

export async function saveInstanceConfiguration(
  input: unknown,
  userId?: string,
): Promise<InstallationStatusDTO> {
  await assertInstallationAccess(userId);
  const body = installationInstanceSchema.parse(input);
  const row = await getOrCreateInstallation();
  if (row.state !== "instance_configuration")
    throw new BadRequestError("Instance settings cannot be saved at this step");
  if (row.administratorUserId) {
    await prisma.user.update({
      where: { id: row.administratorUserId },
      data: { timeZone: body.timeZone },
    });
  }
  const completedSteps = appendCompleted(parseCompletedSteps(row.completedSteps), "instance");
  await prisma.installation.update({
    where: { id: "default" },
    data: { instanceConfig: body, state: "storage_configuration", completedSteps },
  });
  await logInstallation("installation.instance_saved");
  return getInstallationStatus();
}

export async function getStorageOptionsForWizard() {
  await assertInstallationIncomplete();
  return listStorageOptions();
}

export async function testStorageConfiguration(input: unknown) {
  await assertInstallationIncomplete();
  const body = installationStorageSchema.parse(input);
  return testStorage(body.mode, body.customPath);
}

export async function saveStorageConfiguration(
  input: unknown,
  userId?: string,
): Promise<InstallationStatusDTO> {
  await assertInstallationAccess(userId);
  const body = installationStorageSchema.parse(input);
  const test = await testStorage(body.mode, body.customPath);
  if (!test.ok) throw new BadRequestError(test.message);
  const row = await getOrCreateInstallation();
  if (row.state !== "storage_configuration")
    throw new BadRequestError("Storage cannot be saved at this step");
  const completedSteps = appendCompleted(parseCompletedSteps(row.completedSteps), "storage");
  await prisma.installation.update({
    where: { id: "default" },
    data: { storageConfig: body, state: "network_configuration", completedSteps },
  });
  await logInstallation("installation.storage_saved", { mode: body.mode });
  return getInstallationStatus();
}

export async function getNetworkOptionsForWizard() {
  await assertInstallationIncomplete();
  return getNetworkOptions();
}

export async function testNetworkConfiguration(input: unknown) {
  await assertInstallationIncomplete();
  return testNetwork(installationNetworkSchema.parse(input));
}

export async function saveNetworkConfiguration(
  input: unknown,
  userId?: string,
): Promise<InstallationStatusDTO> {
  await assertInstallationAccess(userId);
  const body = installationNetworkSchema.parse(input);
  const test = await testNetwork(body);
  if (!test.ok) throw new BadRequestError(test.message);
  const row = await getOrCreateInstallation();
  if (row.state !== "network_configuration")
    throw new BadRequestError("Network settings cannot be saved at this step");
  const completedSteps = appendCompleted(parseCompletedSteps(row.completedSteps), "network");
  await prisma.installation.update({
    where: { id: "default" },
    data: {
      networkConfig: { ...body, accessUrl: test.accessUrl },
      state: "startup_configuration",
      completedSteps,
    },
  });
  await logInstallation("installation.network_saved");
  return getInstallationStatus();
}

export async function saveStartupConfiguration(
  input: unknown,
  userId?: string,
): Promise<InstallationStatusDTO> {
  await assertInstallationAccess(userId);
  const body = installationStartupSchema.parse(input);
  const row = await getOrCreateInstallation();
  if (row.state !== "startup_configuration")
    throw new BadRequestError("Startup settings cannot be saved at this step");
  const completedSteps = appendCompleted(parseCompletedSteps(row.completedSteps), "startup");
  await prisma.installation.update({
    where: { id: "default" },
    data: { startupConfig: body, state: "backup_configuration", completedSteps },
  });
  await logInstallation("installation.startup_saved");
  return getInstallationStatus();
}

export async function saveBackupConfiguration(
  input: unknown,
  userId?: string,
): Promise<InstallationStatusDTO> {
  await assertInstallationAccess(userId);
  const body = installationBackupSchema.parse(input);
  if (body.automaticBackups) {
    const test = await testStorage("recommended");
    if (!test.ok) throw new BadRequestError("Automatic backups require a valid storage location");
  }
  const row = await getOrCreateInstallation();
  if (row.state !== "backup_configuration")
    throw new BadRequestError("Backup settings cannot be saved at this step");
  const completedSteps = appendCompleted(parseCompletedSteps(row.completedSteps), "backup");
  await prisma.installation.update({
    where: { id: "default" },
    data: { backupConfig: body, state: "review", completedSteps },
  });
  await logInstallation("installation.backup_saved");
  return getInstallationStatus();
}

export async function getReview(userId?: string): Promise<InstallationReviewDTO> {
  await assertInstallationAccess(userId);
  await reconcileInstallationState();
  const row = await getOrCreateInstallation();

  if (!row.administratorUserId) {
    throw new BadRequestError(
      "Your account was not created. Return to the account step and try again.",
      {
        code: "SETUP_ACCOUNT_MISSING",
        step: "administrator",
      },
    );
  }

  const admin = await prisma.user.findUnique({
    where: { id: row.administratorUserId },
    select: { email: true, username: true, displayName: true },
  });
  if (!admin) {
    throw new BadRequestError(
      "Your account was not created. Return to the account step and try again.",
      {
        code: "SETUP_ACCOUNT_MISSING",
        step: "administrator",
      },
    );
  }

  const instance = (row.instanceConfig ?? DEFAULT_INSTANCE) as typeof DEFAULT_INSTANCE;
  const storage = (row.storageConfig ?? { mode: "recommended" }) as { mode: string };
  const network = (row.networkConfig ?? { localNetworkAccess: false }) as {
    localNetworkAccess: boolean;
    accessUrl?: string | null;
  };
  const startup = (row.startupConfig ?? { startAutomatically: true }) as {
    startAutomatically: boolean;
  };
  const backup = (row.backupConfig ?? {
    automaticBackups: true,
    frequency: "daily",
    location: "orrbit_storage",
    retentionCount: 7,
  }) as { automaticBackups: boolean; frequency: string; location: string; retentionCount: number };
  return {
    language: row.selectedLanguage ?? "en",
    administratorUsername: admin.username,
    administratorDisplayName: admin.displayName ?? "",
    administratorEmail: admin.email,
    instanceName: instance.instanceName,
    timeZone: instance.timeZone,
    storageLabel: storageLabel(storage.mode),
    localNetworkAccess: network.localNetworkAccess,
    accessUrl: network.accessUrl ?? null,
    startAutomatically: startup.startAutomatically,
    automaticBackups: backup.automaticBackups,
    backupFrequency: backup.frequency,
    backupLocation: backup.location,
    retentionCount: backup.retentionCount,
  };
}

async function updateValidation(stage: string, message: string): Promise<void> {
  await prisma.installation.update({
    where: { id: "default" },
    data: { validationProgress: { stage, message } },
  });
}

async function runValidationPipeline(lockToken: string): Promise<void> {
  const diagnosticReference = randomUUID();
  let currentStage = "saving_settings";
  try {
    const row = await prisma.installation.findUniqueOrThrow({ where: { id: "default" } });
    const storage = row.storageConfig as { mode: string; customPath?: string };
    const network = row.networkConfig as {
      localNetworkAccess: boolean;
      hostname?: string;
      port?: number;
    };
    const startup = row.startupConfig as {
      startAutomatically: boolean;
      openAutomatically: boolean;
      launchFullscreen: boolean;
      keepRunning: boolean;
    };
    const backup = row.backupConfig as {
      automaticBackups: boolean;
      frequency: string;
      backupTime: string;
      location: string;
      retentionCount: number;
      runTestBackup?: boolean;
    };
    const instance = (row.instanceConfig ?? DEFAULT_INSTANCE) as typeof DEFAULT_INSTANCE;

    currentStage = "saving_settings";
    await updateValidation(currentStage, "Saving your settings");
    await applyInstancePreferences({
      language: row.selectedLanguage ?? "en",
      timeZone: instance.timeZone,
      dateFormat: instance.dateFormat,
      timeFormat: instance.timeFormat,
    });
    await applyStorageConfig(storage.mode, storage.customPath);
    currentStage = "preparing_storage";
    await updateValidation(currentStage, "Preparing storage");
    if (!(await verifyStorageAccessible({ mode: storage.mode, path: storage.customPath }))) {
      throw new Error("Storage could not be prepared");
    }
    currentStage = "configuring_instance";
    await updateValidation(currentStage, "Configuring Orrbit");
    if (!row.administratorUserId) throw new Error("Administrator account is missing");
    currentStage = "preparing_startup";
    await updateValidation(currentStage, "Preparing automatic startup");
    await applyStartupConfig(startup);
    currentStage = "preparing_backups";
    await updateValidation(currentStage, "Preparing backups");
    await applyBackupConfig({ ...backup, timeZone: instance.timeZone });
    if (backup.automaticBackups || backup.runTestBackup) {
      const test = await runTestBackup();
      if (!test.ok) throw new Error("The automatic backup test failed");
    }
    currentStage = "checking_network";
    await updateValidation(currentStage, "Checking network access");
    await applyNetworkConfig(network);
    if (!(await verifyNetworkConfig(network))) {
      throw new Error("Orrbit could not use the selected network address");
    }
    currentStage = "checking_health";
    await updateValidation(currentStage, "Checking that Orrbit is working");
    const health = await getSystemHealth();
    if (health.status === "down") throw new Error("Orrbit could not complete the final check");

    currentStage = "finishing";
    await updateValidation(currentStage, "Finishing setup");
    const version = getInstalledVersion();
    const completedSteps = appendCompleted(parseCompletedSteps(row.completedSteps), "success");
    await prisma.installation.update({
      where: { id: "default" },
      data: {
        state: "completed",
        completedAt: new Date(),
        installedVersion: version,
        completedSteps,
        validationProgress: { stage: "finishing", message: "Complete" },
        lockToken: null,
        lockExpiresAt: null,
      },
    });
    await invalidateInstallationSessions();
    await logInstallation("installation.completed", { version, diagnosticReference });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Installation failed";
    const correction = validationCorrectionForStage(currentStage);
    await prisma.installation.updateMany({
      where: { id: "default", lockToken },
      data: {
        state: "failed",
        failureStage: message,
        validationProgress: {
          stage: currentStage,
          message,
          failureCode: correction.code,
          correctionStep: correction.step,
          retryable: true,
        },
        diagnosticReference,
        lockToken: null,
        lockExpiresAt: null,
      },
    });
    await logInstallation("installation.failed", { message, diagnosticReference });
  }
}

function validationCorrectionForStage(stage: string): {
  code: string;
  step: InstallationProgressDTO["correctionStep"];
} {
  switch (stage) {
    case "preparing_storage":
      return { code: "SETUP_STORAGE_UNAVAILABLE", step: "storage" };
    case "configuring_instance":
      return { code: "SETUP_ACCOUNT_MISSING", step: "administrator" };
    case "preparing_startup":
      return { code: "SETUP_STARTUP_FAILED", step: "startup" };
    case "preparing_backups":
      return { code: "SETUP_BACKUP_FAILED", step: "backup" };
    case "checking_network":
      return { code: "SETUP_NETWORK_UNAVAILABLE", step: "network" };
    case "checking_health":
      return { code: "SETUP_INSTANCE_UNAVAILABLE", step: "review" };
    default:
      return { code: "SETUP_VALIDATION_FAILED", step: "review" };
  }
}

export async function applyInstallation(userId?: string): Promise<InstallationProgressDTO> {
  await assertInstallationAccess(userId);
  await reconcileInstallationState();
  const validationFailure = await validateInstallationReady();
  if (validationFailure) {
    throw new BadRequestError(validationFailure.message, {
      code: validationFailure.code,
      step: validationFailure.step,
    });
  }

  const row = await getOrCreateInstallation();
  if (row.state !== "review" && row.state !== "failed") {
    throw new BadRequestError("Installation cannot be applied at this step");
  }
  const lockToken = randomUUID();
  const locked = await prisma.installation.updateMany({
    where: { id: "default", OR: [{ lockToken: null }, { lockExpiresAt: { lt: new Date() } }] },
    data: {
      lockToken,
      lockExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      state: "installation_validation",
      failureStage: null,
      diagnosticReference: null,
    },
  });
  if (locked.count === 0) throw new BadRequestError("Installation is already in progress");
  void runValidationPipeline(lockToken);
  return getInstallationProgress();
}

export async function retryValidation(userId?: string): Promise<InstallationProgressDTO> {
  await assertInstallationAccess(userId);
  const row = await getOrCreateInstallation();
  if (row.state !== "failed") throw new BadRequestError("Nothing to retry");
  await prisma.installation.update({
    where: { id: "default" },
    data: { state: "review", failureStage: null },
  });
  return applyInstallation(userId);
}

export async function getCompletionSummary(): Promise<InstallationCompleteDTO> {
  const row = await getOrCreateInstallation();
  if (row.state !== "completed") throw new BadRequestError("Installation is not complete");
  const instance = (row.instanceConfig ?? DEFAULT_INSTANCE) as typeof DEFAULT_INSTANCE;
  const network = (row.networkConfig ?? {}) as {
    localNetworkAccess?: boolean;
    accessUrl?: string | null;
  };
  const schedule = await readBackupSchedule();
  return {
    instanceName: instance.instanceName,
    version: row.installedVersion ?? getInstalledVersion(),
    accessUrl: network.accessUrl ?? null,
    localNetworkAccess: Boolean(network.localNetworkAccess),
    nextBackupAt: schedule?.nextScheduledAt ?? null,
  };
}

export async function resolveInstallationUserId(
  installationToken: string | undefined,
  bearerUserId: string | undefined,
): Promise<string | undefined> {
  const row = await getOrCreateInstallation();
  if (row.state === "completed") return bearerUserId;
  if (row.administratorUserId && bearerUserId === row.administratorUserId) return bearerUserId;
  const session = await validateInstallationSession(installationToken);
  if (session?.userId === row.administratorUserId) return session.userId;
  if (!row.administratorUserId) return undefined;
  throw new ForbiddenError("Installation session required");
}

export async function resetInstallation(
  userId: string,
  input: unknown,
): Promise<{ backupCreated: boolean; diagnosticReference: string }> {
  const body = installationResetSchema.parse(input);
  const row = await getOrCreateInstallation();
  if (row.state !== "completed") {
    throw new BadRequestError("Installation reset is only available after setup is complete");
  }

  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!user.isInstanceOwner) {
    throw new ForbiddenError("Only the instance owner can reset installation");
  }
  if (!(await verifyPassword(user.passwordHash, body.password))) {
    throw new ForbiddenError("Password confirmation failed");
  }

  const userCount = await prisma.user.count();
  if (userCount > 1) {
    throw new BadRequestError(
      "Installation cannot be reset while other user accounts exist. Remove other accounts first.",
    );
  }

  const diagnosticReference = randomUUID();
  const backup = await runTestBackup();
  if (!backup.ok) {
    throw new BadRequestError(
      "A backup could not be created before reset. Try again or check storage.",
    );
  }

  await invalidateInstallationSessions();
  await prisma.installationSession.deleteMany({ where: { installationId: "default" } });
  await prisma.installation.update({
    where: { id: "default" },
    data: {
      state: "not_started",
      completedSteps: [],
      selectedLanguage: null,
      administratorUserId: null,
      instanceConfig: Prisma.JsonNull,
      storageConfig: Prisma.JsonNull,
      networkConfig: Prisma.JsonNull,
      startupConfig: Prisma.JsonNull,
      backupConfig: Prisma.JsonNull,
      validationProgress: Prisma.JsonNull,
      failureStage: null,
      diagnosticReference,
      installedVersion: null,
      lockToken: null,
      lockExpiresAt: null,
      completedAt: null,
    },
  });

  await prisma.user.delete({ where: { id: userId } });
  await recordSecurityAudit({
    userId,
    action: "installation.reset",
    metadata: { diagnosticReference },
  });
  await logInstallation("installation.reset", { diagnosticReference, userId });

  return { backupCreated: true, diagnosticReference };
}
