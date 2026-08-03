import { z } from "zod";

export const UPDATE_CHANNELS = ["stable", "beta", "development"] as const;
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number];

export const UPDATE_STATES = [
  "idle",
  "checking",
  "update_available",
  "no_update_available",
  "preparing",
  "creating_backup",
  "downloading",
  "verifying",
  "installing",
  "restarting",
  "validating",
  "completed",
  "rollback_started",
  "rollback_completed",
  "failed",
  "cancelled",
] as const;
export type UpdateState = (typeof UPDATE_STATES)[number];

export const UPDATE_PROGRESS_STEPS = [
  "preparing",
  "creating_backup",
  "downloading",
  "verifying",
  "installing",
  "restarting",
  "validating",
  "completed",
] as const;
export type UpdateProgressStep = (typeof UPDATE_PROGRESS_STEPS)[number];

export const updateSignatureSchema = z.object({
  algorithm: z.literal("ed25519"),
  publicKeyId: z.string().min(1).max(64),
  value: z.string().min(1).max(512),
});

export const updateMigrationSchema = z.object({
  id: z.string().min(1).max(128),
  description: z.string().max(2000),
  reversible: z.boolean(),
  required: z.boolean().default(true),
});

export const updateManifestSchema = z.object({
  product: z.literal("orrbit"),
  channel: z.enum(UPDATE_CHANNELS),
  version: z.string().min(1).max(32),
  buildNumber: z.coerce.number().int().positive(),
  publishedAt: z.string().datetime(),
  minimumSupportedVersion: z.string().min(1).max(32),
  supportedArchitectures: z.array(z.string().min(1).max(32)).min(1),
  downloadUrl: z.string().url(),
  packageSizeBytes: z.coerce.number().int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
  releaseNotes: z.string().max(50000),
  mandatory: z.boolean().default(false),
  restartRequired: z.boolean().default(true),
  fullSystemRestartRequired: z.boolean().default(false),
  migrations: z.array(updateMigrationSchema).default([]),
  signature: updateSignatureSchema.optional(),
  minimumFreeStorageBytes: z.coerce
    .number()
    .int()
    .positive()
    .default(512 * 1024 * 1024),
});

export const selectUpdateChannelSchema = z.object({
  channel: z.enum(UPDATE_CHANNELS),
});

export const updateCheckQuerySchema = z.object({
  force: z.coerce.boolean().optional(),
});

export const updateInstallSchema = z.object({
  targetVersion: z.string().min(1).max(32),
  channel: z.enum(UPDATE_CHANNELS).optional(),
});

export const updateCancelSchema = z.object({
  operationId: z.string().uuid(),
});

export type UpdateManifest = z.infer<typeof updateManifestSchema>;
export type UpdateMigrationInfo = z.infer<typeof updateMigrationSchema>;
