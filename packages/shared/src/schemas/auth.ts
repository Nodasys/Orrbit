import { z } from "zod";
import { LIMITS } from "../constants/limits.js";
import { USERNAME_MAX_LENGTH, USERNAME_MIN_LENGTH } from "../constants/usernames.js";
import {
  normalizeUsernameForLookup,
  validateUsernameFormat,
} from "../utils/username.js";

export { normalizeUsernameForLookup, validateUsernameFormat } from "../utils/username.js";

/** @deprecated Use normalizeUsernameForLookup for login lookups only. */
export const normalizeUsername = normalizeUsernameForLookup;

export const usernameSchema = z
  .string()
  .min(USERNAME_MIN_LENGTH)
  .max(USERNAME_MAX_LENGTH)
  .superRefine((value, ctx) => {
    const validation = validateUsernameFormat(value);
    if (!validation.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: validation.reason ?? "INVALID_USERNAME",
      });
    }
  });

export const registerSchema = z
  .object({
    username: usernameSchema,
    displayName: z.string().trim().min(1).max(80),
    email: z.string().trim().email().max(255),
    password: z
      .string()
      .min(LIMITS.PASSWORD_MIN, `Password must be at least ${LIMITS.PASSWORD_MIN} characters`)
      .max(LIMITS.PASSWORD_MAX),
    passwordConfirm: z.string().max(LIMITS.PASSWORD_MAX),
    operationKey: z.string().trim().min(16).max(128),
    invitationToken: z.string().trim().min(16).max(512).optional(),
    acceptedTerms: z.literal(true),
  })
  .refine((value) => value.password === value.passwordConfirm, {
    path: ["passwordConfirm"],
    message: "Passwords do not match",
  });

export const loginSchema = z.object({
  identifier: z.string().trim().min(1).max(255),
  password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
});

export const usernameCheckQuerySchema = z.object({
  username: z.string().min(1).max(USERNAME_MAX_LENGTH),
});

export const login2faSchema = z.object({
  challengeToken: z.string().min(1),
  code: z.string().trim().min(6).max(16),
});

export const twoFactorVerifySchema = z.object({
  code: z.string().trim().length(6),
});

export const twoFactorDisableSchema = z.object({
  password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
  code: z.string().trim().min(6).max(16),
});

export const twoFactorSetupSchema = z.object({
  password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
});

export const regenerateRecoveryCodesSchema = z.object({
  password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
});

export const emailVerifySchema = z.object({
  token: z.string().min(1),
});

export const resendEmailVerificationSchema = z.object({
  email: z.string().email().max(255),
});

export const emailChangeRequestSchema = z.object({
  newEmail: z.string().email().max(255),
  password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
});

export const emailChangeConfirmSchema = z.object({
  token: z.string().min(1),
});

export const changeUsernameSchema = z.object({
  username: usernameSchema,
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

export const logoutSchema = z.object({
  refreshToken: z.string().min(1),
});

export const passwordResetRequestSchema = z.object({
  email: z.string().trim().email().max(255),
});

export const passwordResetConfirmSchema = z
  .object({
    token: z.string().min(16).max(512),
    password: z
      .string()
      .min(LIMITS.PASSWORD_MIN)
      .max(LIMITS.PASSWORD_MAX),
    passwordConfirm: z.string().max(LIMITS.PASSWORD_MAX),
  })
  .refine((value) => value.password === value.passwordConfirm, {
    path: ["passwordConfirm"],
    message: "Passwords do not match",
  });

export const completeOnboardingSchema = z.object({
  version: z.number().int().positive().max(100),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type Login2faInput = z.infer<typeof login2faSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type LogoutInput = z.infer<typeof logoutSchema>;
export type ChangeUsernameInput = z.infer<typeof changeUsernameSchema>;
export type ResendEmailVerificationInput = z.infer<
  typeof resendEmailVerificationSchema
>;
export type PasswordResetRequestInput = z.infer<typeof passwordResetRequestSchema>;
export type PasswordResetConfirmInput = z.infer<typeof passwordResetConfirmSchema>;
