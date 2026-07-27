import { randomUUID } from "node:crypto";
import { redactSensitive, redactText } from "@orrbit/shared";
import type {
  DiagnosticReport,
  DiagnosticRepairAction,
  DiagnosticsSnapshot,
} from "../preload/bridge-types.js";

const PRIVATE_KEY =
  /^(content|body|draft|drafttext|message|messagetext|email|displayname|username|workspacename|attachmentname|filename|contactname|invitecode|signedurl)$/i;
const WINDOWS_PATH = /[A-Za-z]:\\(?:Users|Documents and Settings)\\[^"'\r\n]+/gi;
const HOME_PATH = /\/(?:home|Users)\/[^/\s]+(?:\/[^\s"'<>]*)?/gi;
const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

export const DIAGNOSTIC_REPAIR_ACTIONS = new Set<DiagnosticRepairAction>([
  "runtime-caches",
  "old-logs",
]);

export function isDiagnosticRepairAction(value: unknown): value is DiagnosticRepairAction {
  return typeof value === "string" && DIAGNOSTIC_REPAIR_ACTIONS.has(value as DiagnosticRepairAction);
}

export function sanitizeDiagnosticText(value: string): string {
  return redactText(value)
    .replace(WINDOWS_PATH, "[LOCAL_PATH]")
    .replace(HOME_PATH, "[LOCAL_PATH]")
    .replace(EMAIL, "[EMAIL]");
}

export function sanitizeDiagnosticValue(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): unknown {
  const centrallyRedacted = depth === 0 ? redactSensitive(value) : value;
  if (typeof centrallyRedacted === "string") return sanitizeDiagnosticText(centrallyRedacted);
  if (centrallyRedacted === null || typeof centrallyRedacted !== "object") {
    return centrallyRedacted;
  }
  if (depth >= 8 || seen.has(centrallyRedacted)) return "[REDACTED]";
  seen.add(centrallyRedacted);
  if (Array.isArray(centrallyRedacted)) {
    return centrallyRedacted.map((item) =>
      sanitizeDiagnosticValue(item, depth + 1, seen),
    );
  }
  return Object.fromEntries(
    Object.entries(centrallyRedacted).map(([key, item]) => [
      key,
      PRIVATE_KEY.test(key)
        ? "[REDACTED]"
        : sanitizeDiagnosticValue(item, depth + 1, seen),
    ]),
  );
}

export function buildDiagnosticReport(
  diagnostics: DiagnosticsSnapshot,
  renderer: DiagnosticReport["renderer"],
  recentLogs: Array<Record<string, unknown>>,
  options: { id?: string; now?: string } = {},
): DiagnosticReport {
  const generatedAt = options.now ?? new Date().toISOString();
  return sanitizeDiagnosticValue({
    reportId: options.id ?? randomUUID(),
    generatedAt,
    summary: `Orrbit ${diagnostics.application.version} diagnostics generated ${generatedAt}`,
    diagnostics,
    renderer,
    recentLogs,
  }) as DiagnosticReport;
}

export function shouldRateLimitLog(
  previous: { signature: string; at: number } | undefined,
  signature: string,
  now: number,
): boolean {
  return Boolean(previous && previous.signature === signature && now - previous.at < 30_000);
}

export function shouldRotateLog(size: number, maximum: number): boolean {
  return Number.isFinite(size) && size >= maximum;
}
