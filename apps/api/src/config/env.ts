import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import { z } from "zod";

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, "../../../../.env") });

const DEV_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),

  API_HOST: z.string().default("0.0.0.0"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: z.string().min(1, "REDIS_URL is required"),

  JWT_ACCESS_SECRET: z.string().min(1, "JWT_ACCESS_SECRET is required"),
  JWT_REFRESH_SECRET: z.string().min(1, "JWT_REFRESH_SECRET is required"),
  JWT_ACCESS_TTL: z.string().default("15m"),
  JWT_REFRESH_TTL: z.string().default("30d"),

  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_LOCAL_DIR: z.string().default("./storage/uploads"),
  PUBLIC_BASE_URL: z.string().url().default("http://localhost:4000"),

  ENCRYPTION_MASTER_KEY: z
    .string()
    .default(DEV_ENCRYPTION_KEY)
    .refine((value) => Buffer.from(value, "base64").length >= 32, {
      message: "ENCRYPTION_MASTER_KEY must be base64 encoding at least 32 bytes",
    }),
  ENCRYPTION_KEY_VERSION: z.coerce.number().int().positive().default(1),
  TOTP_ISSUER: z.string().default("Orrbit"),
  EMAIL_FROM: z.string().default("noreply@orrbit.local"),
  APP_BASE_URL: z.string().url().default("http://localhost:4000"),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),

  GIPHY_API_KEY: z.string().optional(),
  GIF_DEFAULT_PROVIDER: z.enum(["internal", "giphy", "disabled"]).default("internal"),
  UPDATER_BASE_URL: z.string().url().default("http://127.0.0.1:4001"),
  UPDATER_INTERNAL_TOKEN: z
    .string()
    .default("dev_updater_internal_token_change_me"),
  ORRBIT_UPDATE_ADMIN_USER_IDS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
  ORRBIT_SELF_HOSTED: z
    .string()
    .optional()
    .default("false")
    .transform((value) => value === "true" || value === "1"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment configuration:");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export const corsOrigins = env.CORS_ORIGIN.split(",")
  .map((o) => o.trim())
  .filter(Boolean);

export const isProd = env.NODE_ENV === "production";

export const publicBaseUrl = env.PUBLIC_BASE_URL.replace(/\/$/, "");

export const smtpConfigured = Boolean(env.SMTP_HOST && env.SMTP_PORT);

if (isProd && !smtpConfigured && !env.ORRBIT_SELF_HOSTED) {
  console.error("SMTP_HOST and SMTP_PORT are required in production (or set ORRBIT_SELF_HOSTED=true for LAN)");
  process.exit(1);
}

if (isProd && env.ENCRYPTION_MASTER_KEY === DEV_ENCRYPTION_KEY) {
  console.error("Set a unique ENCRYPTION_MASTER_KEY in production");
  process.exit(1);
}
