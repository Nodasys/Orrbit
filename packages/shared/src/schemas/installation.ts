import { z } from "zod";
import { LIMITS } from "../constants/limits.js";

export const INSTALLATION_STATES = [
  "not_started",
  "language_selection",
  "administrator_creation",
  "instance_configuration",
  "storage_configuration",
  "network_configuration",
  "startup_configuration",
  "backup_configuration",
  "review",
  "installation_validation",
  "completed",
  "failed",
] as const;

export type InstallationState = (typeof INSTALLATION_STATES)[number];

export const INSTALLATION_WIZARD_STEPS = [
  "welcome",
  "language",
  "administrator",
  "instance",
  "storage",
  "network",
  "startup",
  "backup",
  "review",
  "applying",
  "success",
] as const;

export type InstallationWizardStep = (typeof INSTALLATION_WIZARD_STEPS)[number];

export const INSTALLATION_LANGUAGES = ["en", "fr"] as const;

export const installationLanguageSchema = z.object({
  language: z.enum(INSTALLATION_LANGUAGES),
});

export { installationAccountSchema, installationAdministratorSchema } from "./instance-admin.js";

export const installationInstanceSchema = z.object({
  instanceName: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional(),
  organizationName: z.string().trim().max(120).optional(),
  timeZone: z.string().trim().min(1).max(64),
  dateFormat: z.enum(["MDY", "DMY", "YMD"]),
  timeFormat: z.enum(["12h", "24h"]),
});

export const STORAGE_MODES = ["recommended", "custom", "external"] as const;

export const installationStorageSchema = z.object({
  mode: z.enum(STORAGE_MODES),
  customPath: z.string().trim().max(512).optional(),
});

export const installationNetworkSchema = z.object({
  localNetworkAccess: z.boolean(),
  hostname: z.string().trim().max(63).optional(),
  port: z.coerce.number().int().min(1024).max(65535).optional(),
});

export const installationStartupSchema = z.object({
  startAutomatically: z.boolean(),
  openAutomatically: z.boolean(),
  launchFullscreen: z.boolean(),
  keepRunning: z.boolean(),
});

export const BACKUP_FREQUENCIES = ["daily", "weekly", "manual"] as const;
export const BACKUP_RETENTION_PRESETS = [7, 14, 30] as const;

export const installationBackupSchema = z.object({
  automaticBackups: z.boolean(),
  frequency: z.enum(BACKUP_FREQUENCIES),
  backupTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  location: z.enum(["orrbit_storage", "external", "custom"]),
  customLocation: z.string().trim().max(512).optional(),
  retentionCount: z.coerce.number().int().min(1).max(90),
  runTestBackup: z.boolean().optional(),
});

export const installationResetSchema = z.object({
  password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
  confirmation: z.literal("RESET ORRBIT"),
});

export const installationValidationStages = [
  "saving_settings",
  "preparing_storage",
  "configuring_instance",
  "preparing_startup",
  "preparing_backups",
  "checking_network",
  "checking_health",
  "finishing",
] as const;

export type InstallationValidationStage = (typeof installationValidationStages)[number];
