import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import { z } from "zod";
import { UPDATE_CHANNELS } from "@orrbit/shared";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const repoRoot = resolve(__dirname, "../../..");

loadEnv({ path: resolve(repoRoot, ".env") });

/**
 * Environment variables for the update worker.
 *
 * UPDATE_DATA_DIR          - Root directory for update state, downloads, releases (default: ./data/update)
 * UPDATE_MANIFEST_PATH     - Local manifest JSON path (default: updates/sample/manifest.json)
 * UPDATE_MANIFEST_URL      - Remote manifest URL when source is http
 * UPDATE_MANIFEST_SOURCE   - Manifest provider: local | http (default: local)
 * UPDATE_CHANNEL           - Release channel: stable | beta | development (default: stable)
 * UPDATER_PORT             - Listen port, 127.0.0.1 only (default: 4001)
 * UPDATER_INTERNAL_TOKEN   - Shared secret for internal API auth (required)
 * UPDATE_API_HEALTH_URL    - Base URL for API health checks (default: http://127.0.0.1:4000)
 * UPDATE_MAX_PACKAGE_BYTES - Maximum downloadable package size (default: 512MB)
 * UPDATE_ARCHITECTURE      - Target architecture: arm64 | amd64 (auto-detected from process.arch)
 */
function mapProcessArch(): "arm64" | "amd64" {
  if (process.arch === "arm64") return "arm64";
  return "amd64";
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  UPDATE_DATA_DIR: z.string().default("./data/update"),
  UPDATE_MANIFEST_PATH: z.string().optional(),
  UPDATE_MANIFEST_URL: z.string().url().optional(),
  UPDATE_MANIFEST_SOURCE: z.enum(["local", "http"]).default("local"),
  UPDATE_CHANNEL: z.enum(UPDATE_CHANNELS).default("stable"),
  UPDATER_PORT: z.coerce.number().int().positive().default(4001),
  UPDATER_HOST: z.string().default("127.0.0.1"),
  UPDATER_INTERNAL_TOKEN: z.string().min(16, "UPDATER_INTERNAL_TOKEN must be at least 16 characters"),
  UPDATE_API_HEALTH_URL: z.string().url().default("http://127.0.0.1:4000"),
  UPDATE_MAX_PACKAGE_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(512 * 1024 * 1024),
  UPDATE_ARCHITECTURE: z.enum(["arm64", "amd64"]).optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid update worker environment configuration:");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const raw = parsed.data;

export const config = {
  nodeEnv: raw.NODE_ENV,
  isProd: raw.NODE_ENV === "production",
  dataDir: resolve(repoRoot, raw.UPDATE_DATA_DIR),
  manifestPath: resolve(
    repoRoot,
    raw.UPDATE_MANIFEST_PATH ?? "updates/sample/manifest.json",
  ),
  manifestUrl: raw.UPDATE_MANIFEST_URL ?? null,
  manifestSource: raw.UPDATE_MANIFEST_SOURCE,
  channel: raw.UPDATE_CHANNEL,
  port: raw.UPDATER_PORT,
  host: raw.UPDATER_HOST,
  internalToken: raw.UPDATER_INTERNAL_TOKEN,
  apiHealthBaseUrl: raw.UPDATE_API_HEALTH_URL.replace(/\/$/, ""),
  maxPackageBytes: raw.UPDATE_MAX_PACKAGE_BYTES,
  architecture: raw.UPDATE_ARCHITECTURE ?? mapProcessArch(),
  repoRoot,
} as const;

export type AppConfig = typeof config;
