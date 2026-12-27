import { z } from "zod";
import { redactText } from "../utils/redaction.js";

/**
 * Crash reports and version starts that a desktop app sends to its publisher, only when the
 * person turned it on. They identify an installation by a random id, never a person: no
 * account, no IP address, no message content.
 */

export const DESKTOP_HEALTH_CHANNELS = ["stable", "beta", "development"] as const;
export type DesktopHealthChannel = (typeof DESKTOP_HEALTH_CHANNELS)[number];

export const DESKTOP_CRASH_KINDS = [
  "main-fatal",
  "unhandled-rejection",
  "renderer-gone",
  "renderer-error",
  "gpu-gone",
  "native-crash",
  "startup-failure",
  "window-unresponsive",
] as const;
export type DesktopCrashKind = (typeof DESKTOP_CRASH_KINDS)[number];

/** Kinds that stop the app or a window, and count against a version's rollout. */
export const DESKTOP_FATAL_CRASH_KINDS: readonly DesktopCrashKind[] = [
  "main-fatal",
  "renderer-gone",
  "native-crash",
  "startup-failure",
];

export const DESKTOP_CRASH_PROCESSES = ["main", "renderer", "gpu", "utility", "unknown"] as const;

export const DESKTOP_HEALTH_LIMITS = {
  MESSAGE_MAX: 500,
  STACK_MAX: 4000,
  BATCH_MAX: 20,
} as const;

const version = z
  .string()
  .trim()
  .max(32)
  .regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, "Invalid version");
const installationId = z.string().uuid();
const shortText = (max: number) => z.string().trim().max(max);

export const desktopCrashReportSchema = z
  .object({
    id: z.string().uuid(),
    installationId,
    appVersion: version,
    channel: z.enum(DESKTOP_HEALTH_CHANNELS),
    platform: shortText(16),
    arch: shortText(16),
    osVersion: shortText(64).optional(),
    electronVersion: shortText(32).optional(),
    kind: z.enum(DESKTOP_CRASH_KINDS),
    process: z.enum(DESKTOP_CRASH_PROCESSES),
    message: shortText(DESKTOP_HEALTH_LIMITS.MESSAGE_MAX),
    stack: z.string().max(DESKTOP_HEALTH_LIMITS.STACK_MAX).optional(),
    occurredAt: z.string().datetime(),
    uptimeSeconds: z.number().int().min(0).max(10_000_000).optional(),
    safeMode: z.boolean().default(false),
  })
  .strict();
export type DesktopCrashReport = z.infer<typeof desktopCrashReportSchema>;

export const desktopCrashBatchSchema = z
  .object({
    reports: z.array(desktopCrashReportSchema).min(1).max(DESKTOP_HEALTH_LIMITS.BATCH_MAX),
  })
  .strict();

/** "This installation started this version and reached a working window." */
export const desktopVersionStartSchema = z
  .object({
    installationId,
    appVersion: version,
    channel: z.enum(DESKTOP_HEALTH_CHANNELS),
    platform: shortText(16),
    arch: shortText(16),
  })
  .strict();
export type DesktopVersionStart = z.infer<typeof desktopVersionStartSchema>;

export const desktopRolloutQuerySchema = z.object({
  channel: z.enum(DESKTOP_HEALTH_CHANNELS),
});

export const desktopRolloutHaltSchema = z
  .object({
    channel: z.enum(DESKTOP_HEALTH_CHANNELS),
    version,
  })
  .strict();

export const desktopHealthSummaryQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(30).default(14),
});

export interface DesktopRolloutStatusDTO {
  channel: DesktopHealthChannel;
  haltedVersions: string[];
}

export interface DesktopVersionHealthDTO {
  version: string;
  channel: DesktopHealthChannel;
  installations: number;
  crashedInstallations: number;
  reports: number;
  crashRate: number;
  halted: { reason: "auto" | "manual"; at: string } | null;
}

export interface DesktopCrashGroupDTO {
  signature: string;
  kind: DesktopCrashKind;
  process: (typeof DESKTOP_CRASH_PROCESSES)[number];
  message: string;
  stack: string | null;
  count: number;
  installations: number;
  versions: string[];
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface DesktopHealthSummaryDTO {
  days: number;
  versions: DesktopVersionHealthDTO[];
  groups: DesktopCrashGroupDTO[];
  haltPolicy: { minInstallations: number; crashRate: number };
}

const HOME_DIR = /([A-Za-z]:[\\/]+Users[\\/]+|\/home\/|\/Users\/)[^\\/\s:'")]+/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const ASAR_PATH = /(?:file:\/\/\/?)?[^\s()'"]*?app\.asar[\\/]/gi;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

/**
 * Removes what could point to a person from a crash message or stack: secrets, the user's
 * folder name, e-mail addresses, ids, and where the app is installed.
 */
export function scrubCrashText(value: string, max: number): string {
  return redactText(value)
    .replace(ASAR_PATH, "app.asar/")
    .replace(HOME_DIR, "$1<user>")
    .replace(EMAIL, "<email>")
    .replace(UUID, "<id>")
    .slice(0, max);
}
