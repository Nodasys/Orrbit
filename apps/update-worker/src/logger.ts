import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { config } from "./config.js";
import { paths } from "./paths.js";

const SECRET_KEYS = new Set([
  "token",
  "secret",
  "password",
  "authorization",
  "updater_internal_token",
  "internaltoken",
]);

type LogLevel = "debug" | "info" | "warn" | "error";

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  context?: Record<string, unknown>;
}

function redactValue(key: string, value: unknown): unknown {
  if (SECRET_KEYS.has(key.toLowerCase())) {
    return "[REDACTED]";
  }
  if (typeof value === "string" && value === config.internalToken) {
    return "[REDACTED]";
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return redactObject(value as Record<string, unknown>);
  }
  return value;
}

function redactObject(obj: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    result[key] = redactValue(key, value);
  }
  return result;
}

async function writeLog(entry: LogEntry): Promise<void> {
  const line = `${JSON.stringify(entry)}\n`;
  await mkdir(dirname(paths.logFile), { recursive: true });
  await appendFile(paths.logFile, line, "utf8");

  const consoleLine = `[update-worker] ${entry.level.toUpperCase()} ${entry.message}`;
  if (entry.level === "error") {
    console.error(consoleLine, entry.context ? redactObject(entry.context) : "");
  } else if (entry.level === "warn") {
    console.warn(consoleLine, entry.context ? redactObject(entry.context) : "");
  } else if (config.nodeEnv === "development") {
    console.log(consoleLine, entry.context ? redactObject(entry.context) : "");
  }
}

function log(level: LogLevel, message: string, context?: Record<string, unknown>): void {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    context: context ? redactObject(context) : undefined,
  };
  void writeLog(entry).catch((error: unknown) => {
    console.error("[update-worker] failed to write log", error);
  });
}

export const logger = {
  debug: (message: string, context?: Record<string, unknown>) => log("debug", message, context),
  info: (message: string, context?: Record<string, unknown>) => log("info", message, context),
  warn: (message: string, context?: Record<string, unknown>) => log("warn", message, context),
  error: (message: string, context?: Record<string, unknown>) => log("error", message, context),
};
