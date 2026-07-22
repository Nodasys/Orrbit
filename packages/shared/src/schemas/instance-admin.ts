import { z } from "zod";

export const registrationPolicySchema = z.object({
  policy: z.enum(["open", "invitation_only", "approval_required", "disabled"]),
});
import { ALL_INSTANCE_PERMISSIONS } from "../constants/instance-permissions.js";
import { LIMITS } from "../constants/limits.js";
import { usernameSchema } from "./auth.js";

const permissionSchema = z.enum(
  ALL_INSTANCE_PERMISSIONS as unknown as [string, ...string[]],
);

export const createInstanceRoleSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  permissions: z.record(z.boolean()).optional(),
});

export const updateInstanceRoleSchema = createInstanceRoleSchema.partial();

export const reorderInstanceRolesSchema = z.object({
  roleIds: z.array(z.string().uuid()).min(1),
});

export const assignInstanceMemberRolesSchema = z.object({
  roleIds: z.array(z.string().uuid()),
});

export const transferOwnershipSchema = z.object({
  targetUserId: z.string().uuid(),
  password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
  confirmation: z.literal("TRANSFER OWNERSHIP"),
});

export const createInstanceUserSchema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().min(1).max(80),
  email: z.string().email().max(255),
  password: z
    .string()
    .min(LIMITS.PASSWORD_MIN)
    .max(LIMITS.PASSWORD_MAX),
  roleIds: z.array(z.string().uuid()).optional(),
});

export const installationAccountSchema = z
  .object({
    username: usernameSchema,
    displayName: z.string().trim().min(1).max(80),
    email: z.string().email().max(255),
    password: z
      .string()
      .min(LIMITS.PASSWORD_MIN, `Password must be at least ${LIMITS.PASSWORD_MIN} characters`)
      .max(LIMITS.PASSWORD_MAX),
    passwordConfirm: z.string().min(1).max(LIMITS.PASSWORD_MAX),
  })
  .refine((value) => value.password === value.passwordConfirm, {
    message: "Passwords do not match",
    path: ["passwordConfirm"],
  });

/** @deprecated Use installationAccountSchema */
export const installationAdministratorSchema = installationAccountSchema;
