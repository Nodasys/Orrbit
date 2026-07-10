import { z } from "zod";

export const INVITE_EXPIRATION_OPTIONS = [
  "1h",
  "24h",
  "7d",
  "never",
] as const;

export const INVITE_MAX_USES_OPTIONS = [
  "unlimited",
  "1",
  "5",
  "10",
] as const;

export const createWorkspaceInviteSchema = z.object({
  expiresIn: z.enum(INVITE_EXPIRATION_OPTIONS).default("24h"),
  maxUses: z.enum(INVITE_MAX_USES_OPTIONS).default("unlimited"),
});

export const workspaceInviteParamsSchema = z.object({
  workspaceId: z.string().uuid(),
  inviteId: z.string().uuid(),
});

export const inviteCodeParamSchema = z.object({
  code: z.string().trim().min(8).max(64),
});

export type CreateWorkspaceInviteInput = z.infer<typeof createWorkspaceInviteSchema>;
