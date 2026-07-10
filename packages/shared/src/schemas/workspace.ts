import { z } from "zod";
import { LIMITS } from "../constants/limits.js";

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
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

export const workspaceIdParamSchema = z.object({
  workspaceId: z.string().uuid(),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;
