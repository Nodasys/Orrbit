import { z } from "zod";
import { LIMITS } from "../constants/limits.js";

export const requestAccountDeletionSchema = z
  .object({
    password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
    confirmation: z.string().trim().min(1).max(200),
    coolingOffDays: z.number().int().min(1).max(30).optional(),
  })
  .strict();

export const cancelAccountDeletionSchema = z
  .object({
    identifier: z.string().trim().min(1).max(255),
    password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
  })
  .strict();

export const transferWorkspaceOwnershipSchema = z
  .object({
    targetUserId: z.string().uuid(),
    password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
    confirmation: z.string().trim().min(1).max(200),
  })
  .strict();

export const requestWorkspaceDeletionSchema = z
  .object({
    password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
    confirmation: z.string().trim().min(1).max(200),
    coolingOffDays: z.number().int().min(1).max(30).optional(),
  })
  .strict();

export const cancelWorkspaceDeletionSchema = z
  .object({
    password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
  })
  .strict();

export const exportDownloadTokenSchema = z
  .object({ token: z.string().trim().min(32).max(512) })
  .strict();

export type RequestAccountDeletionInput = z.infer<
  typeof requestAccountDeletionSchema
>;
export type TransferWorkspaceOwnershipInput = z.infer<
  typeof transferWorkspaceOwnershipSchema
>;
export type RequestWorkspaceDeletionInput = z.infer<
  typeof requestWorkspaceDeletionSchema
>;
