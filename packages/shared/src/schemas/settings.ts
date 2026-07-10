import { z } from "zod";
import { LIMITS } from "../constants/limits.js";
import { WORKSPACE_ROLES } from "../constants/roles.js";

const optionalText = (max: number) =>
  z.string().trim().max(max).nullable().optional();

const preferenceDocumentSchema = z
  .record(z.unknown())
  .refine((value) => JSON.stringify(value).length <= 65_536, {
    message: "Preferences must be at most 64 KB",
  });

export const updateProfileSchema = z
  .object({
    displayName: z.string().trim().min(1).max(LIMITS.DISPLAY_NAME_MAX).optional(),
    username: z
      .string()
      .trim()
      .min(3)
      .max(32)
      .regex(/^[a-zA-Z0-9._-]+$/)
      .nullable()
      .optional(),
    email: z.string().email().max(255).optional(),
    phone: optionalText(32),
    jobTitle: optionalText(100),
    company: optionalText(100),
    location: optionalText(100),
    biography: optionalText(2_000),
    profileBannerUrl: z.string().url().max(2_048).nullable().optional(),
    customStatus: optionalText(128),
    statusExpiresAt: z.string().datetime().nullable().optional(),
    timeZone: optionalText(100),
    websiteUrl: z.string().url().max(2_048).nullable().optional(),
    socialLinks: z.array(z.string().url().max(2_048)).max(10).optional(),
    recoveryEmail: z.string().email().max(255).nullable().optional(),
  })
  .strict();

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

export const AVATAR_ALLOWED_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
] as const;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(LIMITS.PASSWORD_MAX),
    newPassword: z
      .string()
      .min(LIMITS.PASSWORD_MIN)
      .max(LIMITS.PASSWORD_MAX),
  })
  .strict()
  .refine((value) => value.currentPassword !== value.newPassword, {
    path: ["newPassword"],
    message: "New password must differ from current password",
  });

export const updatePreferencesSchema = z
  .object({
    version: z.number().int().positive().default(1),
    preferences: preferenceDocumentSchema,
  })
  .strict();

export const notificationPreferencesSchema = z
  .object({
    desktop: z.boolean().default(true),
    browser: z.boolean().default(false),
    mentionsOnly: z.boolean().default(false),
    directMessages: z.boolean().default(true),
    groupMessages: z.boolean().default(true),
    workspace: z.boolean().default(true),
    calls: z.boolean().default(true),
    eventReminders: z.boolean().default(true),
    preview: z.boolean().default(true),
    durationSeconds: z.number().int().min(1).max(60).default(5),
    doNotDisturb: z
      .object({
        enabled: z.boolean(),
        start: z.string().regex(/^\d{2}:\d{2}$/),
        end: z.string().regex(/^\d{2}:\d{2}$/),
        timeZone: z.string().max(100),
      })
      .nullable()
      .default(null),
    workspaceOverrides: z.record(z.string().uuid(), z.boolean()).default({}),
    channelOverrides: z.record(z.string().uuid(), z.boolean()).default({}),
  })
  .strict();

export const updateSessionSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    trusted: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "No session changes provided");

export const sessionIdParamSchema = z.object({ sessionId: z.string().uuid() });
export const revokeOtherSessionsSchema = z
  .object({ keepSessionId: z.string().uuid().optional() })
  .strict()
  .default({});

export const confirmPasswordSchema = z
  .object({ password: z.string().min(1).max(LIMITS.PASSWORD_MAX) })
  .strict();

export const settingsPageQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  action: z.string().trim().max(100).optional(),
});

export const exportSectionsSchema = z
  .object({
    sections: z
      .array(
        z.enum([
          "account",
          "profile",
          "messages",
          "files",
          "workspaces",
          "loginHistory",
        ]),
      )
      .min(1)
      .max(6),
  })
  .strict();

export const exportIdParamSchema = z.object({ exportId: z.string().uuid() });

export const workspaceMemberParamsSchema = z.object({
  workspaceId: z.string().uuid(),
  memberId: z.string().uuid(),
});

export const workspaceRoleParamsSchema = z.object({
  workspaceId: z.string().uuid(),
  roleId: z.string().uuid(),
});

export const updateWorkspaceMemberProfileSchema = z.object({
  displayName: z.preprocess(
    (value) => {
      if (value === null || value === undefined) return null;
      if (typeof value === "string") {
        const trimmed = value.trim();
        return trimmed.length === 0 ? null : trimmed;
      }
      return value;
    },
    z.string().min(1).max(32).nullable(),
  ),
});

export type UpdateWorkspaceMemberProfileInput = z.infer<
  typeof updateWorkspaceMemberProfileSchema
>;

export const memberListQuerySchema = z.object({
  search: z.string().trim().max(100).default(""),
  role: z.enum(WORKSPACE_ROLES).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const addWorkspaceMemberSchema = z
  .object({
    email: z.string().email().max(255),
    role: z.enum(WORKSPACE_ROLES).default("member"),
    customRoleId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const updateWorkspaceMemberSchema = z
  .object({
    role: z.enum(WORKSPACE_ROLES).optional(),
    customRoleId: z.string().uuid().nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "No member changes provided");

export const permissionDocumentSchema = z
  .record(z.boolean())
  .refine((value) => Object.keys(value).length <= 100, {
    message: "A role can define at most 100 permissions",
  });

export const createWorkspaceRoleSchema = z
  .object({
    name: z.string().trim().min(1).max(50),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#f97316"),
    sortOrder: z.number().int().min(0).max(10_000).default(0),
    permissions: permissionDocumentSchema.default({}),
  })
  .strict();

export const updateWorkspaceRoleSchema = createWorkspaceRoleSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, "No role changes provided");

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;
export type NotificationPreferencesInput = z.infer<
  typeof notificationPreferencesSchema
>;
export type UpdateSessionInput = z.infer<typeof updateSessionSchema>;
export type ExportSectionsInput = z.infer<typeof exportSectionsSchema>;
export type MemberListQuery = z.infer<typeof memberListQuerySchema>;
export type AddWorkspaceMemberInput = z.infer<typeof addWorkspaceMemberSchema>;
export type UpdateWorkspaceMemberInput = z.infer<
  typeof updateWorkspaceMemberSchema
>;
export type CreateWorkspaceRoleInput = z.infer<
  typeof createWorkspaceRoleSchema
>;
export type UpdateWorkspaceRoleInput = z.infer<
  typeof updateWorkspaceRoleSchema
>;
