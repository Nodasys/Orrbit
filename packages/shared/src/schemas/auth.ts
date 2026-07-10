import { z } from "zod";
import { LIMITS } from "../constants/limits.js";

export const registerSchema = z.object({
  email: z.string().email().max(255),
  password: z
    .string()
    .min(LIMITS.PASSWORD_MIN, `Password must be at least ${LIMITS.PASSWORD_MIN} characters`)
    .max(LIMITS.PASSWORD_MAX),
  displayName: z.string().trim().min(1).max(LIMITS.DISPLAY_NAME_MAX),
});

export const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(LIMITS.PASSWORD_MAX),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

export const logoutSchema = z.object({
  refreshToken: z.string().min(1),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type LogoutInput = z.infer<typeof logoutSchema>;
