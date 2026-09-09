import {
  appendFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from "node:fs/promises";
import { basename, join } from "node:path";
import {
  app,
  dialog,
  type BrowserWindow,
  type IpcMain,
  Notification,
  session,
  shell,
} from "electron";
import { DIAGNOSTICS_CHANNELS } from "../ipc-channels.js";
import type {
  DiagnosticRepairAction,
  DiagnosticReport,
  DiagnosticsSnapshot,
  StartupDiagnosticEvent,
} from "../preload/bridge-types.js";
import { getAppActivityState } from "./app-activity.js";
import { getRecoveryStatus } from "./app-recovery.js";
import { getDesktopUpdateStatus } from "./desktop-updates.js";
import {
  buildDiagnosticReport,
  isDiagnosticRepairAction,
  sanitizeDiagnosticValue,
  shouldRateLimitLog,
  shouldRotateLog,
} from "./diagnostics-core.js";
import { trustedIpcHandler } from "./trusted-renderer.js";
import { getE2eeFoundationStorageStatus } from "./e2ee-state-store.js";
import { readMachineSettings } from "./machine-settings.js";

const MAX_LOG_BYTES = 1024 * 1024;
const RETAINED_LOGS = 5;
const RETENTION_DAYS = 7;
const LOG_DIR = () => join(app.getPath("userData"), "logs");
const LOG_FILE = () => join(LOG_DIR(), "orrbit.log");
const startedAt = Date.now();
let cachedSnapshot: { value: DiagnosticsSnapshot; at: number } | null = null;
let verboseUntil = 0;
let logWrite = Promise.resolve();
let previousLog: { signature: string; at: number } | undefined;

async function pathBytes(path: string, budget = { remaining: 20_000 }): Promise<number> {
  if (budget.remaining-- <= 0) return 0;
  const info = await stat(path).catch(() => null);
  if (!info) return 0;
  if (info.isFile()) return info.size;
  if (!info.isDirectory()) return 0;
  const entries = await readdir(path, { withFileTypes: true }).catch(() => []);
  let total = 0;
  for (const entry of entries) {
    if (budget.remaining <= 0 || entry.isSymbolicLink()) break;
    total += await pathBytes(join(path, entry.name), budget);
  }
  return total;
}

async function rotateLogs(): Promise<void> {
  const size = await stat(LOG_FILE())
    .then((value) => value.size)
    .catch(() => 0);
  if (!shouldRotateLog(size, MAX_LOG_BYTES)) return;
  await rm(`${LOG_FILE()}.${RETAINED_LOGS}`, { force: true });
  for (let index = RETAINED_LOGS - 1; index >= 1; index -= 1) {
    await rename(`${LOG_FILE()}.${index}`, `${LOG_FILE()}.${index + 1}`).catch(() => undefined);
  }
  await rename(LOG_FILE(), `${LOG_FILE()}.1`).catch(() => undefined);
}

export function diagnosticLog(
  level: "debug" | "info" | "warn" | "error",
  event: string,
  details: Record<string, unknown> = {},
): void {
  if (level === "debug" && verboseUntil <= Date.now() && app.isPackaged) return;
  const sanitized = sanitizeDiagnosticValue({ level, event, details });
  const signature = JSON.stringify(sanitized);
  const now = Date.now();
  if (shouldRateLimitLog(previousLog, signature, now)) return;
  previousLog = { signature, at: now };
  logWrite = logWrite
    .catch(() => undefined)
    .then(async () => {
      await mkdir(LOG_DIR(), { recursive: true });
      await rotateLogs();
      await appendFile(
        LOG_FILE(),
        `${JSON.stringify({ at: new Date(now).toISOString(), ...(sanitized as object) })}\n`,
        { encoding: "utf8", mode: 0o600 },
      );
    });
}

async function recentLogs(): Promise<Array<Record<string, unknown>>> {
  const text = await readFile(LOG_FILE(), "utf8").catch(() => "");
  return text
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-200)
    .flatMap((line) => {
      try {
        return [sanitizeDiagnosticValue(JSON.parse(line)) as Record<string, unknown>];
      } catch {
        return [];
      }
    });
}

async function clearExpiredLogs(): Promise<void> {
  const threshold = Date.now() - RETENTION_DAYS * 24 * 60 * 60_000;
  const entries = await readdir(LOG_DIR(), { withFileTypes: true }).catch(() => []);
  await Promise.all(
    entries
      .filter((entry) => entry.isFile() && /^orrbit\.log\.\d+$/.test(entry.name))
      .map(async (entry) => {
        const path = join(LOG_DIR(), entry.name);
        const info = await stat(path).catch(() => null);
        if (info && info.mtimeMs < threshold) await rm(path, { force: true });
      }),
  );
}

async function availableDiskBytes(): Promise<number | null> {
  try {
    const value = await statfs(app.getPath("userData"));
    return Number(value.bavail) * Number(value.bsize);
  } catch {
    return null;
  }
}

async function buildSnapshot(): Promise<DiagnosticsSnapshot> {
  if (cachedSnapshot && Date.now() - cachedSnapshot.at < 30_000) return cachedSnapshot.value;
  const root = app.getPath("userData");
  const [
    settings,
    runtimeCacheBytes,
    offlineStateBytes,
    updateBytes,
    logBytes,
    freeBytes,
    e2eeStorage,
  ] = await Promise.all([
    readMachineSettings(),
    Promise.all([
      pathBytes(join(root, "Cache")),
      pathBytes(join(root, "Code Cache")),
      pathBytes(join(root, "GPUCache")),
      pathBytes(join(root, "Service Worker")),
    ]).then((values) => values.reduce((sum, value) => sum + value, 0)),
    pathBytes(join(root, "offline-state.bin")),
    pathBytes(join(root, "desktop-update-packages")),
    pathBytes(LOG_DIR()),
    availableDiskBytes(),
    getE2eeFoundationStorageStatus(),
  ]);
  const recovery = getRecoveryStatus();
  const update = getDesktopUpdateStatus();
  const value: DiagnosticsSnapshot = {
    generatedAt: new Date().toISOString(),
    application: {
      version: app.getVersion(),
      channel: update.channel,
      electronVersion: process.versions.electron,
      operatingSystem: `${process.platform} ${process.getSystemVersion()}`,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      backgroundMode: getAppActivityState(),
      safeMode: recovery.safeMode,
      hardwareAcceleration: settings.hardwareAcceleration,
      packaged: app.isPackaged,
      lastHealthyAt: recovery.lastHealthyAt,
      lastRecoveryAt: recovery.events.at(-1)?.at ?? null,
    },
    storage: {
      runtimeCacheBytes,
      offlineStateBytes,
      mediaCacheBytes: null,
      updateBytes,
      logBytes,
      availableDiskBytes: freeBytes,
      localDatabase: "unavailable",
      searchIndex: "unavailable",
    },
    background: {
      notificationsAvailable: Notification.isSupported(),
      notificationPaused:
        settings.notificationPauseUntil === "indefinite" ||
        (typeof settings.notificationPauseUntil === "string" &&
          Date.parse(settings.notificationPauseUntil) > Date.now()),
      privacy: settings.notificationPrivacy,
      trayEnabled: settings.showTray,
      startupWithWindows: settings.startWithWindows,
      backgroundAllowed: settings.closeBehavior === "tray",
      doNotDisturb: null,
    },
    logging: {
      verboseUntil: verboseUntil > Date.now() ? new Date(verboseUntil).toISOString() : null,
      retentionDays: RETENTION_DAYS,
      maximumFileBytes: MAX_LOG_BYTES,
    },
    e2eeFoundation: {
      securityClaim: "End-to-end encryption is not currently available",
      protocol: "unavailable",
      storage: e2eeStorage.storage,
      localSearch: "unavailable",
      productionReady: false,
      protocolSpikePackaged: false,
    },
  };
  cachedSnapshot = { value, at: Date.now() };
  return value;
}

function validateRendererSummary(value: unknown): DiagnosticReport["renderer"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid diagnostic report summary");
  }
  const candidate = value as Record<string, unknown>;
  return sanitizeDiagnosticValue({
    connection: candidate.connection ?? {},
    messages: candidate.messages ?? {},
    update: candidate.update ?? {},
    resourcePolicy: candidate.resourcePolicy ?? {},
  }) as DiagnosticReport["renderer"];
}

async function createReport(renderer: unknown): Promise<DiagnosticReport> {
  return buildDiagnosticReport(
    await buildSnapshot(),
    validateRendererSummary(renderer),
    await recentLogs(),
  );
}

async function repair(action: DiagnosticRepairAction): Promise<{ ok: true }> {
  if (action === "runtime-caches") {
    await session.defaultSession.clearCache();
    await session.defaultSession.clearStorageData({
      storages: ["serviceworkers", "cachestorage", "shadercache"],
    });
  } else {
    const entries = await readdir(LOG_DIR(), { withFileTypes: true }).catch(() => []);
    await Promise.all(
      entries
        .filter((entry) => entry.isFile() && /^orrbit\.log\.\d+$/.test(entry.name))
        .map((entry) => rm(join(LOG_DIR(), basename(entry.name)), { force: true })),
    );
  }
  cachedSnapshot = null;
  diagnosticLog("info", "diagnostic-repair", { action });
  return { ok: true };
}

export function registerDiagnosticsHandlers(
  ipcMain: IpcMain,
  getWindow: () => BrowserWindow | null,
): void {
  void clearExpiredLogs();
  diagnosticLog("info", "startup-stage", {
    applicationVersion: app.getVersion(),
    process: "main",
    stage: "main_process",
    outcome: "succeeded",
    durationMs: Date.now() - startedAt,
    errorCategory: null,
  });
  const guard = <A extends unknown[], R>(
    handler: (event: Electron.IpcMainInvokeEvent, ...args: A) => R,
  ) => trustedIpcHandler(getWindow, handler);

  ipcMain.handle(
    DIAGNOSTICS_CHANNELS.GET,
    guard(() => buildSnapshot()),
  );
  ipcMain.handle(
    DIAGNOSTICS_CHANNELS.PREVIEW_REPORT,
    guard((_event, renderer: unknown) => createReport(renderer)),
  );
  ipcMain.handle(
    DIAGNOSTICS_CHANNELS.EXPORT_REPORT,
    guard(async (_event, renderer: unknown) => {
      const report = await createReport(renderer);
      const result = await dialog.showSaveDialog({
        defaultPath: `orrbit-diagnostics-${report.reportId}.json`,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (result.canceled || !result.filePath) return { ok: false, canceled: true };
      await writeFile(result.filePath, `${JSON.stringify(report, null, 2)}\n`, {
        encoding: "utf8",
        mode: 0o600,
      });
      diagnosticLog("info", "diagnostic-report-exported");
      return { ok: true, canceled: false };
    }),
  );
  ipcMain.handle(
    DIAGNOSTICS_CHANNELS.REPAIR,
    guard((_event, action: unknown) => {
      if (!isDiagnosticRepairAction(action)) throw new Error("Unsupported repair action");
      return repair(action);
    }),
  );
  ipcMain.handle(
    DIAGNOSTICS_CHANNELS.OPEN_LOGS,
    guard(async () => {
      await mkdir(LOG_DIR(), { recursive: true });
      const reason = await shell.openPath(LOG_DIR());
      return reason ? { ok: false, reason } : { ok: true };
    }),
  );
  ipcMain.handle(
    DIAGNOSTICS_CHANNELS.CLEAR_OLD_LOGS,
    guard(() => repair("old-logs")),
  );
  ipcMain.handle(
    DIAGNOSTICS_CHANNELS.SET_VERBOSE,
    guard((_event, enabled: unknown) => {
      if (typeof enabled !== "boolean") throw new Error("Invalid verbose logging state");
      verboseUntil = enabled ? Date.now() + 30 * 60_000 : 0;
      cachedSnapshot = null;
      diagnosticLog(
        "info",
        enabled ? "verbose-diagnostics-enabled" : "verbose-diagnostics-disabled",
      );
      return { verboseUntil: verboseUntil ? new Date(verboseUntil).toISOString() : null };
    }),
  );
  ipcMain.handle(
    DIAGNOSTICS_CHANNELS.STARTUP_EVENT,
    guard((_event, input: unknown) => {
      if (!isStartupDiagnosticEvent(input)) throw new Error("Invalid startup diagnostic event");
      diagnosticLog(
        input.outcome === "failed" || input.outcome === "timed_out" ? "error" : "info",
        "startup-stage",
        {
          applicationVersion: app.getVersion(),
          process: input.process,
          stage: input.stage,
          outcome: input.outcome,
          durationMs: input.durationMs,
          errorCategory: input.errorCategory ?? null,
          attemptId: input.attemptId ?? null,
          operationId: input.operationId ?? null,
          callSite: input.callSite ?? null,
          transport: input.transport ?? null,
          destinationHostname: input.destinationHostname ?? null,
          endpointCategory: input.endpointCategory ?? null,
          cancellationReason: input.cancellationReason ?? null,
        },
      );
    }),
  );
  diagnosticLog("info", "diagnostics-ready", { packaged: app.isPackaged });
}

const STARTUP_PROCESSES = new Set(["preload", "renderer"]);
const STARTUP_STAGES = new Set([
  "main_process",
  "preload_ready",
  "renderer_startup",
  "loading_configuration",
  "checking_instance",
  "checking_compatibility",
  "restoring_session",
  "refreshing_session",
  "loading_account",
  "connecting_realtime",
  "synchronizing_messages",
  "loading_workspaces",
  "preparing_local_data",
  "application_shell",
  "ready",
]);
const STARTUP_OUTCOMES = new Set(["started", "succeeded", "failed", "timed_out", "cancelled"]);
const STARTUP_TRANSPORTS = new Set(["http", "socket_io", "local_storage", "ipc"]);

function isOptionalBoundedString(value: unknown, maxLength = 100): boolean {
  return value === undefined || (typeof value === "string" && value.length <= maxLength);
}

function isOptionalPositiveInteger(value: unknown): boolean {
  return value === undefined || (Number.isInteger(value) && Number(value) > 0);
}

function isStartupDiagnosticEvent(value: unknown): value is StartupDiagnosticEvent {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const event = value as Partial<StartupDiagnosticEvent>;
  return (
    STARTUP_PROCESSES.has(String(event.process)) &&
    STARTUP_STAGES.has(String(event.stage)) &&
    STARTUP_OUTCOMES.has(String(event.outcome)) &&
    typeof event.durationMs === "number" &&
    Number.isFinite(event.durationMs) &&
    event.durationMs >= 0 &&
    event.durationMs <= 120_000 &&
    isOptionalBoundedString(event.errorCategory) &&
    isOptionalPositiveInteger(event.attemptId) &&
    isOptionalPositiveInteger(event.operationId) &&
    isOptionalBoundedString(event.callSite) &&
    (event.transport === undefined || STARTUP_TRANSPORTS.has(String(event.transport))) &&
    isOptionalBoundedString(event.destinationHostname, 253) &&
    isOptionalBoundedString(event.endpointCategory) &&
    isOptionalBoundedString(event.cancellationReason)
  );
}
