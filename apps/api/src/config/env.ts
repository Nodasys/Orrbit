import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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
  /**
   * Set to true only when every request comes through a reverse proxy that sets X-Forwarded-For.
   * Otherwise a client could pick its own address and walk around the rate limits.
   */
  TRUST_PROXY: z
    .string()
    .optional()
    .default("false")
    .transform((value) => value === "true" || value === "1"),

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

  // Linked accounts. Discord and GitHub appear once both values are set; their
  // redirect URL is PUBLIC_BASE_URL + /api/connections/<provider>/callback.
  DISCORD_CLIENT_ID: z.string().trim().optional(),
  DISCORD_CLIENT_SECRET: z.string().trim().optional(),
  GITHUB_CLIENT_ID: z.string().trim().optional(),
  GITHUB_CLIENT_SECRET: z.string().trim().optional(),
  /** Steam sign-in needs no key. Set to false to hide it. */
  STEAM_LINKING_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  /** Optional: shows the Steam persona name through the official API instead of the public profile. */
  STEAM_WEB_API_KEY: z.string().trim().optional(),
  GIF_DEFAULT_PROVIDER: z.enum(["internal", "giphy", "disabled"]).default("internal"),
  UPDATER_BASE_URL: z.string().url().default("http://127.0.0.1:4001"),
  UPDATER_INTERNAL_TOKEN: z.string().default("dev_updater_internal_token_change_me"),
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

  BACKUP_ENABLED: z
    .string()
    .optional()
    .default("false")
    .transform((value) => value === "true" || value === "1"),
  BACKUP_ROOT: z.string().default("./storage/backups"),
  BACKUP_PASSPHRASE_FILE: z.string().optional(),
  BACKUP_CONFIG_PATHS: z.string().default(""),
  BACKUP_STORAGE_SOURCE: z.string().optional(),
  BACKUP_REMOTE_DEST: z.string().optional(),
  BACKUP_DAILY_RETENTION: z.coerce.number().int().min(1).max(90).default(7),
  BACKUP_WEEKLY_RETENTION: z.coerce.number().int().min(1).max(52).default(4),
  BACKUP_MONTHLY_RETENTION: z.coerce.number().int().min(1).max(24).default(6),
  BACKUP_RPO_HOURS: z.coerce.number().int().positive().default(24),
  BACKUP_RTO_MINUTES: z.coerce.number().int().positive().default(120),
  BACKUP_SCHEDULE_UTC: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .default("02:00"),
  BACKUP_RESTORE_TEST_DAYS: z.coerce.number().int().positive().max(90).default(7),
  METRICS_TOKEN: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().min(24).optional(),
  ),
  OPERATOR_ALLOWED_IPS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
  MIN_SUPPORTED_CLIENT_VERSION: z
    .string()
    .regex(/^\d+\.\d+\.\d+(?:[-+].*)?$/)
    .default("0.1.0"),
  RECOMMENDED_CLIENT_VERSION: z
    .string()
    .regex(/^\d+\.\d+\.\d+(?:[-+].*)?$/)
    .default("0.1.0"),
  ALERT_WEBHOOK_URL: z.string().url().optional(),
  ALERT_COOLDOWN_MINUTES: z.coerce.number().int().positive().max(1440).default(60),
  RELIABILITY_RESULTS_DIR: z.string().optional(),
  /** Written by deploy/vps/ipv6-keepalive. Unset hides IPv6 from the System status page. */
  IPV6_KEEPALIVE_LOG: z.string().optional(),
  /** A desktop version stops rolling out once this many installations started it... */
  DESKTOP_HALT_MIN_INSTALLATIONS: z.coerce.number().int().min(1).max(100_000).default(5),
  /** ...and at least this share of them crashed with it (0.25 = one in four). */
  DESKTOP_HALT_CRASH_RATE: z.coerce.number().min(0.01).max(1).default(0.25),

  // Media / attachments
  ATTACHMENTS_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  ATTACHMENTS_STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  ATTACHMENTS_LOCAL_PATH: z.string().default("./storage/uploads/media"),
  ATTACHMENTS_TEMP_PATH: z.string().default("./storage/uploads/media/temp"),
  ATTACHMENTS_MAX_FILE_SIZE: z.coerce.number().int().positive().default(104_857_600),
  ATTACHMENTS_MAX_FILES_PER_MESSAGE: z.coerce.number().int().positive().default(10),
  ATTACHMENTS_TEMP_RETENTION_HOURS: z.coerce.number().int().positive().default(1),
  ATTACHMENTS_DELETED_GRACE_DAYS: z.coerce.number().int().positive().default(7),
  ATTACHMENTS_CDN_BASE_URL: z.string().url().optional(),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_SERVER_SIDE_ENCRYPTION: z.enum(["AES256", "none"]).default("AES256"),
  S3_FORCE_PATH_STYLE: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value === "true" || value === "1"),
  IMAGE_MAX_DIMENSION: z.coerce.number().int().positive().default(12_000),
  IMAGE_PREVIEW_DIMENSION: z.coerce.number().int().positive().default(1080),
  IMAGE_THUMBNAIL_DIMENSION: z.coerce.number().int().positive().default(256),
  IMAGE_FULLSCREEN_DIMENSION: z.coerce.number().int().positive().default(2048),
  IMAGE_AVIF_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  IMAGE_WEBP_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  IMAGE_ORIGINAL_RETENTION: z
    .string()
    .optional()
    .default("false")
    .transform((value) => value === "true" || value === "1"),
  VIDEO_MAX_DURATION: z.coerce.number().int().positive().default(600),
  VIDEO_MAX_RESOLUTION: z.coerce.number().int().positive().default(1080),
  VIDEO_MAX_FPS: z.coerce.number().int().positive().default(30),
  VIDEO_AV1_ENABLED: z
    .string()
    .optional()
    .default("false")
    .transform((value) => value === "true" || value === "1"),
  VIDEO_H264_FALLBACK: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  VIDEO_WORKER_CONCURRENCY: z.coerce.number().int().positive().default(1),
  IMAGE_WORKER_CONCURRENCY: z.coerce.number().int().positive().default(2),
  FFMPEG_THREADS: z.coerce.number().int().positive().default(1),
  MEDIA_PROCESSING_TIMEOUT_MS: z.coerce.number().int().positive().default(600_000),
  MEDIA_INLINE_PROCESSING: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  MEDIA_WORKER_ID: z.string().default("api"),
  STORAGE_QUOTA_WARNING_PERCENT: z.coerce.number().int().min(1).max(99).default(85),
  ANTIVIRUS_ENABLED: z
    .string()
    .optional()
    .default("false")
    .transform((value) => value === "true" || value === "1"),
  ANTIVIRUS_COMMAND: z.string().optional(),

  // Document discovery / search / bulk / data-saver
  DOCUMENT_PREVIEWS_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  PDF_PREVIEW_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  OFFICE_PREVIEW_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  ARCHIVE_PREVIEW_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  DOCUMENT_SEARCH_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  DOCUMENT_OCR_ENABLED: z
    .string()
    .optional()
    .default("false")
    .transform((value) => value === "true" || value === "1"),
  DOCUMENT_MAX_SIZE: z.coerce.number().int().positive().default(52_428_800),
  DOCUMENT_MAX_PAGES: z.coerce.number().int().positive().default(200),
  DOCUMENT_WORKER_CONCURRENCY: z.coerce.number().int().positive().default(1),
  BULK_DOWNLOAD_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  BULK_DOWNLOAD_MAX_ITEMS: z.coerce.number().int().positive().default(100),
  BULK_DOWNLOAD_MAX_TOTAL_BYTES: z.coerce.number().int().positive().default(524_288_000),
  BULK_DOWNLOAD_MAX_ARCHIVE_BYTES: z.coerce.number().int().positive().default(629_145_600),
  BULK_DOWNLOAD_MAX_JOBS_PER_USER: z.coerce.number().int().positive().default(3),
  BULK_DOWNLOAD_RETENTION_SECONDS: z.coerce.number().int().positive().default(3_600),
  DATA_SAVER_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  LARGE_DOWNLOAD_WARNING_BYTES: z.coerce.number().int().positive().default(26_214_400),
  LOW_BANDWIDTH_VIDEO_VARIANT_ENABLED: z
    .string()
    .optional()
    .default("false")
    .transform((value) => value === "true" || value === "1"),

  // Self-hosted realtime voice/video. Secrets are optional while disabled so
  // migrations and text-only recovery remain operable.
  VOICE_ENABLED: z
    .string()
    .optional()
    .default("false")
    .transform((value) => value === "true" || value === "1"),
  LIVEKIT_API_URL: z.string().url().default("http://127.0.0.1:7880"),
  LIVEKIT_WS_URL: z.string().url().default("ws://127.0.0.1:7880"),
  LIVEKIT_API_KEY: z.string().min(6).optional(),
  LIVEKIT_API_SECRET: z.string().min(32).optional(),
  VOICE_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(600).default(300),

  // DM advanced messaging
  DM_EDITING_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  DM_EDIT_WINDOW_SECONDS: z.coerce.number().int().min(0).default(0),
  DM_EDIT_HISTORY_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  DM_EDIT_HISTORY_VISIBILITY: z.enum(["conversation", "author_admins"]).default("conversation"),
  DM_MAX_REVISIONS: z.coerce.number().int().positive().default(50),
  DM_THREADS_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  DM_FORWARDING_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  DM_MULTI_SELECT_LIMIT: z.coerce.number().int().positive().default(20),
  DM_SPOILERS_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),

  // Channel advanced messaging
  CHANNEL_EDIT_HISTORY_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  CHANNEL_EDIT_WINDOW_SECONDS: z.coerce.number().int().min(0).default(0),
  CHANNEL_MAX_REVISIONS: z.coerce.number().int().positive().default(50),
  CHANNEL_FORWARDING_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  CHANNEL_MULTI_SELECT_LIMIT: z.coerce.number().int().positive().default(20),
  CHANNEL_SPOILERS_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),

  // Composition / delivery controls
  CLIPBOARD_IMAGE_UPLOADS_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  DRAG_DROP_UPLOADS_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  VOICE_MESSAGES_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  VOICE_MESSAGE_MAX_DURATION_SECONDS: z.coerce.number().int().positive().default(300),
  VOICE_MESSAGE_MAX_SIZE: z.coerce.number().int().positive().default(10_485_760),
  VOICE_MESSAGE_TARGET_BITRATE: z.coerce.number().int().positive().default(24_000),
  SCHEDULED_MESSAGES_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  SCHEDULED_MESSAGE_MAX_DAYS_AHEAD: z.coerce.number().int().positive().default(30),
  SCHEDULED_MESSAGE_MAX_PER_USER: z.coerce.number().int().positive().default(50),
  TEMPORARY_MESSAGES_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  VIEW_ONCE_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  TEMPORARY_MESSAGE_MAX_LIFETIME: z.coerce.number().int().positive().default(604_800),
  TEMPORARY_MESSAGE_GRACE_PERIOD: z.coerce.number().int().positive().default(60),
  DRAFT_UPLOAD_RETENTION: z.coerce.number().int().positive().default(24),
  MESSAGE_GALLERY_MAX_VISIBLE_ITEMS: z.coerce.number().int().positive().default(4),
  ORIGINAL_FILE_UPLOADS_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
  CHUNKED_UPLOADS_ENABLED: z
    .string()
    .optional()
    .default("true")
    .transform((value) => value !== "false" && value !== "0"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  throw new Error(
    `Invalid environment configuration: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`,
  );
}

export const env = parsed.data;

if (env.VOICE_ENABLED && (!env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET)) {
  throw new Error("LIVEKIT_API_KEY and LIVEKIT_API_SECRET are required when VOICE_ENABLED=true");
}

export const voiceConfigured = Boolean(
  env.VOICE_ENABLED && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET,
);

export const corsOrigins = env.CORS_ORIGIN.split(",")
  .map((o) => o.trim())
  .filter(Boolean);

export const isProd = env.NODE_ENV === "production";

export const publicBaseUrl = env.PUBLIC_BASE_URL.replace(/\/$/, "");

export const smtpConfigured = Boolean(
  env.SMTP_HOST &&
    env.SMTP_PORT &&
    !["0", "false", "disabled"].includes(env.SMTP_HOST.trim().toLowerCase()),
);

if (isProd && !smtpConfigured && !env.ORRBIT_SELF_HOSTED) {
  throw new Error(
    "SMTP_HOST and SMTP_PORT are required in production (or set ORRBIT_SELF_HOSTED=true for LAN)",
  );
}

if (isProd && env.ENCRYPTION_MASTER_KEY === DEV_ENCRYPTION_KEY) {
  throw new Error("Set a unique ENCRYPTION_MASTER_KEY in production");
}

const INSECURE_UPDATER_INTERNAL_TOKEN = "dev_updater_internal_token_change_me";
if (isProd && env.UPDATER_INTERNAL_TOKEN === INSECURE_UPDATER_INTERNAL_TOKEN) {
  throw new Error("Set a unique UPDATER_INTERNAL_TOKEN in production");
}
