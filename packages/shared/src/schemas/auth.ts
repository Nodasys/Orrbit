import { z } from "zod";
import {
  RESERVED_USERNAMES,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  USERNAME_PATTERN,
} from "../constants/usernames.js";
import { LIMITS } from "../constants/limits.js";

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateUsernameFormat(username: string): {
  valid: boolean;
  reason?: string;
  normalizedUsername?: string;
} {
  const normalized = normalizeUsername(username);

  if (normalized.length < USERNAME_MIN_LENGTH) {
    return { valid: false, reason: "USERNAME_TOO_SHORT", normalizedUsername: normalized };
  }
  if (normalized.length > USERNAME_MAX_LENGTH) {
    return { valid: false, reason: "USERNAME_TOO_LONG", normalizedUsername: normalized };
  }
  if (!USERNAME_PATTERN.test(normalized)) {
    return { valid: false, reason: "USERNAME_INVALID_FORMAT", normalizedUsername: normalized };
  }
  if (normalized.includes("..")) {
    return { valid: false, reason: "USERNAME_CONSECUTIVE_DOTS", normalizedUsername: normalized };
  }
  if (RESERVED_USERNAMES.has(normalized)) {
    return { valid: false, reason: "USERNAME_RESERVED", normalizedUsername: normalized };
  }

  return { valid: true, normalizedUsername: normalized };
}

export const usernameSchema = z
  .string()
  .trim()
  .min(USERNAME_MIN_LENGTH)
  .max(USERNAME_MAX_LENGTH)
  .transform(normalizeUsername)
  .refine((value) => USERNAME_PATTERN.test(value), "Invalid username format")
  .refine((value) => !value.includes(".."), "Username cannot contain consecutive dots")
  .refine((value) => !RESERVED_USERNAMES.has(value), "Username is reserved");

export const registerSchema = z.object({
  username: usernameSchema,
  email: z.string().email().max(255),
  password: z
    .string()
    .min(LIMITS.PASSWORD_MIN, `Password must be at least ${LIMITS.PASSWORD_MIN} characters`)
    .max(LIMITS.PASSWORD_MAX),
});

export const loginSchema = z.object({
  identifier: z.string().trim().min(1).max(255),
  password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
});

export const usernameCheckQuerySchema = z.object({
  username: z.string().trim().min(1).max(USERNAME_MAX_LENGTH),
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

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type Login2faInput = z.infer<typeof login2faSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type LogoutInput = z.infer<typeof logoutSchema>;
export type ChangeUsernameInput = z.infer<typeof changeUsernameSchema>;
export type ResendEmailVerificationInput = z.infer<
  typeof resendEmailVerificationSchema
>;
