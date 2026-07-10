import { z } from "zod";
import { WORKFLOW_COLOR_KEYS } from "../constants/conversations.js";
import { LIMITS } from "../constants/limits.js";

const uuid = z.string().uuid();

export const workspaceResourceParamsSchema = z.object({
  workspaceId: uuid,
});

export const createLabelSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.LABEL_NAME_MAX),
  colorKey: z.enum(WORKFLOW_COLOR_KEYS),
});

export const createTeamSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.TEAM_NAME_MAX),
  description: z.string().trim().max(500).nullable().optional(),
  colorKey: z.enum(WORKFLOW_COLOR_KEYS),
  memberIds: z.array(uuid).max(100).default([]),
});

export const updateTeamMembersSchema = z.object({
  memberIds: z.array(uuid).max(100),
});

export const createFolderSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.FOLDER_NAME_MAX),
  sortOrder: z.coerce.number().int().min(0).max(10_000).default(0),
});

export type CreateLabelInput = z.infer<typeof createLabelSchema>;
export type CreateTeamInput = z.infer<typeof createTeamSchema>;
export type UpdateTeamMembersInput = z.infer<typeof updateTeamMembersSchema>;
export type CreateFolderInput = z.infer<typeof createFolderSchema>;
