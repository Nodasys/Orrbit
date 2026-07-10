import { z } from "zod";
import { LIMITS } from "../constants/limits.js";

export const WORKSPACE_VISIBILITY = ["private", "internal"] as const;

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.WORKSPACE_NAME_MAX),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(LIMITS.WORKSPACE_NAME_MAX)
    .regex(/^[a-z0-9-]+$/, "Slug may only contain lowercase letters, numbers and dashes")
    .optional(),
});

export const updateWorkspaceSchema = z
  .object({
    name: z.string().trim().min(1).max(LIMITS.WORKSPACE_NAME_MAX).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    visibility: z.enum(WORKSPACE_VISIBILITY).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

export const workspaceIdParamSchema = z.object({
  workspaceId: z.string().uuid(),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;

export const updateWorkspaceFeaturesSchema = z
  .object({
    conversationsEnabled: z.boolean().optional(),
    foldersEnabled: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

export type UpdateWorkspaceFeaturesInput = z.infer<typeof updateWorkspaceFeaturesSchema>;
