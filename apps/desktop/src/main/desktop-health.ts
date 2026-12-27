import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { release } from "node:os";
import { join } from "node:path";
import {
  DESKTOP_HEALTH_LIMITS,
  type DesktopCrashKind,
  type DesktopCrashReport,
  scrubCrashText,
} from "@orrbit/shared";
import { app, BrowserWindow, crashReporter, type IpcMain } from "electron";
import { DESKTOP_HEALTH_CHANNELS } from "../ipc-channels.js";
import { trustedIpcHandler } from "./trusted-renderer.js";

export { DESKTOP_HEALTH_CHANNELS } from "../ipc-channels.js";

/**
 * Crash reports for the publisher, sent only with consent. "ask" (the default) keeps them on
 * this computer until the person answers; "never" does not even keep them.
 */
export type CrashReportConsent = "ask" | "always" | "never";

type Channel = DesktopCrashReport["channel"];
type QueuedReport = DesktopCrashReport;

interface HealthState {
  version: 1;
  installationId: string;
  consent: CrashReportConsent;
  queue: QueuedReport[];
  sentCount: number;
  lastSentAt: string | null;
  /** Version and day of the last "started fine" message, so it goes once a day at most. */
  lastStart: { version: string; channel: string; at: string } | null;
  /** Native crash dumps already counted. */
  seenDumps: string[];
}

export interface DesktopHealthStatus {
  consent: CrashReportConsent;
  destination: string | null;
  pending: QueuedReport[];
  sentCount: number;
  lastSentAt: string | null;
}

const QUEUE_MAX = 20;
const RENDERER_ERRORS_PER_SESSION = 5;
const FLUSH_EVERY_MS = 10 * 60 * 1000;
const START_EVERY_MS = 24 * 60 * 60 * 1000;

let state: HealthState | null = null;
let baseUrl: string | null = null;
let channelOf: () => Channel = () => "stable";
let registered = false;
let flushTimer: ReturnType<typeof setInterval> | null = null;
let flushing: Promise<void> | null = null;
let rendererErrors = 0;
/** Reports kept before the update channel was known (very early crashes). */
const channelUnknown = new Set<string>();
const rendererSeen = new Set<string>();
const startedAt = Date.now();

function statePath(): string {
  return join(app.getPath("userData"), "desktop-health.json");
}

function load(): HealthState {
  if (state) return state;
  let parsed: Partial<HealthState> = {};
  try {
    parsed = JSON.parse(readFileSync(statePath(), "utf8")) as Partial<HealthState>;
  } catch {
    // First run, or an unreadable file: start fresh.
  }
  const id =
    typeof parsed.installationId === "string" && /^[0-9a-f-]{36}$/i.test(parsed.installationId)
      ? parsed.installationId
      : randomUUID();
  state = {
    version: 1,
    installationId: id,
    consent: parsed.consent === "always" || parsed.consent === "never" ? parsed.consent : "ask",
    queue: Array.isArray(parsed.queue) ? parsed.queue.slice(-QUEUE_MAX) : [],
    sentCount: Number.isSafeInteger(parsed.sentCount) ? (parsed.sentCount as number) : 0,
    lastSentAt: typeof parsed.lastSentAt === "string" ? parsed.lastSentAt : null,
    lastStart: parsed.lastStart && typeof parsed.lastStart === "object" ? parsed.lastStart : null,
    seenDumps: Array.isArray(parsed.seenDumps) ? parsed.seenDumps.slice(-100) : [],
  };
  if (state.installationId !== parsed.installationId) persist();
  return state;
}

/** Synchronous: a fatal error may end the process right after this returns. */
function persist(): void {
  if (!state) return;
  try {
    const path = statePath();
    mkdirSync(app.getPath("userData"), { recursive: true });
    writeFileSync(`${path}.tmp`, JSON.stringify(state), { encoding: "utf8", mode: 0o600 });
    renameSync(`${path}.tmp`, path);
  } catch {
    // Best effort: losing this is not worth failing over.
  }
}

/** Random, made on this computer, never tied to an account. Also used to stagger rollouts. */
export function getInstallationId(): string {
  return load().installationId;
}

export function getDesktopHealthBaseUrl(): string | null {
  return baseUrl;
}

function broadcastStatus(): void {
  const status = getDesktopHealthStatus();
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(DESKTOP_HEALTH_CHANNELS.CHANGED, status);
  }
}

export function getDesktopHealthStatus(): DesktopHealthStatus {
  const current = load();
  return {
    consent: current.consent,
    destination: baseUrl ? new URL(baseUrl).host : null,
    pending: current.queue,
    sentCount: current.sentCount,
    lastSentAt: current.lastSentAt,
  };
}

function describe(detail: unknown): { message: string; stack?: string } {
  if (detail instanceof Error)
    return { message: `${detail.name}: ${detail.message}`, stack: detail.stack };
  if (detail && typeof detail === "object") {
    const value = detail as {
      name?: unknown;
      message?: unknown;
      stack?: unknown;
      reason?: unknown;
      exitCode?: unknown;
    };
    if (typeof value.message === "string") {
      return {
        message: typeof value.name === "string" ? `${value.name}: ${value.message}` : value.message,
        stack: typeof value.stack === "string" ? value.stack : undefined,
      };
    }
    if (typeof value.reason === "string") {
      return {
        message: `${value.reason}${value.exitCode !== undefined ? ` (exit ${String(value.exitCode)})` : ""}`,
      };
    }
  }
  return { message: typeof detail === "string" ? detail : "Unknown error" };
}

const PROCESS_OF: Record<DesktopCrashKind, DesktopCrashReport["process"]> = {
  "main-fatal": "main",
  "unhandled-rejection": "main",
  "renderer-gone": "renderer",
  "renderer-error": "renderer",
  "gpu-gone": "gpu",
  "native-crash": "unknown",
  "startup-failure": "main",
  "window-unresponsive": "renderer",
};

/** Keeps a crash on disk. Nothing leaves the computer here. */
export function recordCrash(
  kind: DesktopCrashKind,
  detail: unknown,
  options?: { safeMode?: boolean; appVersion?: string },
): void {
  try {
    const current = load();
    if (current.consent === "never") return;
    // Crashpad also leaves a minidump for this crash: it is this report, not another one.
    if (kind === "renderer-gone" || kind === "gpu-gone") absorbDumpsSoon();
    const { message, stack } = describe(detail);
    const report: QueuedReport = {
      id: randomUUID(),
      installationId: current.installationId,
      appVersion: options?.appVersion ?? app.getVersion(),
      channel: channelOf(),
      platform: process.platform,
      arch: process.arch,
      osVersion: release().slice(0, 64),
      electronVersion: process.versions.electron?.slice(0, 32),
      kind,
      process: PROCESS_OF[kind],
      message: scrubCrashText(message, DESKTOP_HEALTH_LIMITS.MESSAGE_MAX) || kind,
      stack: stack ? scrubCrashText(stack, DESKTOP_HEALTH_LIMITS.STACK_MAX) : undefined,
      occurredAt: new Date().toISOString(),
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
      safeMode: options?.safeMode ?? false,
    };
    // The same error over and over is one report.
    const duplicate = current.queue.find(
      (item) =>
        item.kind === report.kind &&
        item.message === report.message &&
        item.appVersion === report.appVersion,
    );
    if (duplicate) return;
    if (!registered) channelUnknown.add(report.id);
    current.queue = [...current.queue, report].slice(-QUEUE_MAX);
    persist();
    if (state && app.isReady()) {
      broadcastStatus();
      if (current.consent === "always") void flushReports();
    }
  } catch {
    // Reporting must never be the reason something else fails.
  }
}

async function post(path: string, body: unknown): Promise<Response> {
  if (!baseUrl) throw new Error("No crash report destination");
  return fetch(`${baseUrl}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
}

/** Sends what is waiting. Only on "always", or once when the person says so. */
export function flushReports(options?: { once?: boolean }): Promise<void> {
  flushing ??= (async () => {
    const current = load();
    if (!baseUrl || current.queue.length === 0) return;
    if (current.consent !== "always" && !options?.once) return;
    const batch = current.queue.slice(0, DESKTOP_HEALTH_LIMITS.BATCH_MAX);
    try {
      const response = await post("crashes", { reports: batch });
      // 400: the server will never take these. Dropping them stops a retry loop.
      if (!response.ok && response.status !== 400) return;
      const sent = new Set(batch.map((item) => item.id));
      current.queue = current.queue.filter((item) => !sent.has(item.id));
      if (response.ok) {
        current.sentCount += batch.length;
        current.lastSentAt = new Date().toISOString();
      }
      persist();
      broadcastStatus();
    } catch {
      // Offline: try again later.
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

/** Counts this version as started on this installation, for crash rates. Consent only. */
export async function reportHealthyStart(): Promise<void> {
  const current = load();
  if (current.consent !== "always" || !baseUrl || !app.isPackaged) return;
  const version = app.getVersion();
  const channel = channelOf();
  const last = current.lastStart;
  if (
    last &&
    last.version === version &&
    last.channel === channel &&
    Date.now() - Date.parse(last.at) < START_EVERY_MS
  ) {
    return;
  }
  try {
    const response = await post("starts", {
      installationId: current.installationId,
      appVersion: version,
      channel,
      platform: process.platform,
      arch: process.arch,
    });
    if (response.ok) {
      current.lastStart = { version, channel, at: new Date().toISOString() };
      persist();
    }
  } catch {
    // Best effort: losing this is not worth failing over.
  }
}

function dumpRoot(): string | null {
  try {
    const root = join(app.getPath("crashDumps"), "reports");
    return existsSync(root) ? root : null;
  } catch {
    return null;
  }
}

function dumpNames(root: string): string[] {
  try {
    return readdirSync(root).filter((name) => name.endsWith(".dmp"));
  } catch {
    return [];
  }
}

let absorbTimer: NodeJS.Timeout | null = null;

/** Marks the minidumps on disk now as known, without reporting them. */
function absorbDumps(): void {
  if (absorbTimer) clearTimeout(absorbTimer);
  absorbTimer = null;
  const root = dumpRoot();
  if (!root) return;
  const current = load();
  const fresh = dumpNames(root).filter((name) => !current.seenDumps.includes(name));
  if (fresh.length === 0) return;
  current.seenDumps = [...current.seenDumps, ...fresh].slice(-100);
  persist();
}

/** Crashpad writes the dump of a crash the app just saw shortly after: wait for it. */
function absorbDumpsSoon(): void {
  if (absorbTimer) clearTimeout(absorbTimer);
  absorbTimer = setTimeout(absorbDumps, 3_000);
  absorbTimer.unref?.();
}

/**
 * Native crashes leave a minidump. Its content (memory) never leaves the computer: only the
 * fact that a crash happened is reported. Crashes the app saw happen (a renderer or GPU
 * process gone) are already reported; their dumps are absorbed instead.
 */
function countNativeCrashes(): void {
  const current = load();
  const root = dumpRoot();
  if (!root) return;
  const names = dumpNames(root);
  const fresh = names.filter((name) => !current.seenDumps.includes(name));
  if (fresh.length === 0) return;
  // Dumps that predate this feature are not news.
  const firstRun =
    current.seenDumps.length === 0 && current.sentCount === 0 && current.queue.length === 0;
  current.seenDumps = [...current.seenDumps, ...fresh].slice(-100);
  persist();
  if (firstRun) return;
  for (const name of fresh.slice(0, 3)) {
    let when = new Date();
    try {
      when = statSync(join(root, name)).mtime;
    } catch {
      // Keep the default.
    }
    recordCrash("native-crash", `Native crash (${when.toISOString().slice(0, 16)})`);
  }
}

/** Before app.ready: native crash capture only runs when reports may be kept. */
export function prepareDesktopHealth(): void {
  const current = load();
  if (current.consent === "never") return;
  try {
    crashReporter.start({ uploadToServer: false, compress: true });
  } catch {
    // Best effort: losing this is not worth failing over.
  }
}

export function registerDesktopHealth(
  ipcMain: IpcMain,
  options: {
    getWindow: () => BrowserWindow | null;
    channel: () => Channel;
    baseUrl: string | null;
  },
): void {
  channelOf = options.channel;
  baseUrl = options.baseUrl;
  registered = true;
  const current = load();
  if (channelUnknown.size > 0) {
    for (const item of current.queue) {
      if (channelUnknown.has(item.id)) item.channel = channelOf();
    }
    channelUnknown.clear();
    persist();
  }
  countNativeCrashes();

  const guard = <A extends unknown[], R>(
    handler: (event: Electron.IpcMainInvokeEvent, ...args: A) => R,
  ) => trustedIpcHandler(options.getWindow, handler);

  ipcMain.handle(
    DESKTOP_HEALTH_CHANNELS.GET,
    guard(() => getDesktopHealthStatus()),
  );
  ipcMain.handle(
    DESKTOP_HEALTH_CHANNELS.SET_CONSENT,
    guard((_event, consent: unknown) => {
      if (consent !== "ask" && consent !== "always" && consent !== "never") {
        throw new Error("Invalid consent");
      }
      const current = load();
      current.consent = consent;
      if (consent === "never") current.queue = [];
      persist();
      if (consent === "always") {
        void flushReports();
        void reportHealthyStart();
      }
      broadcastStatus();
      return getDesktopHealthStatus();
    }),
  );
  ipcMain.handle(
    DESKTOP_HEALTH_CHANNELS.SEND_PENDING,
    guard(async () => {
      await flushReports({ once: true });
      return getDesktopHealthStatus();
    }),
  );
  ipcMain.handle(
    DESKTOP_HEALTH_CHANNELS.DISCARD_PENDING,
    guard(() => {
      load().queue = [];
      persist();
      broadcastStatus();
      return getDesktopHealthStatus();
    }),
  );
  ipcMain.handle(
    DESKTOP_HEALTH_CHANNELS.REPORT_RENDERER_ERROR,
    guard((_event, value: unknown) => {
      if (rendererErrors >= RENDERER_ERRORS_PER_SESSION) return;
      const item = value as { message?: unknown; stack?: unknown } | null;
      const message = typeof item?.message === "string" ? item.message.slice(0, 2000) : "";
      if (!message || rendererSeen.has(message)) return;
      rendererSeen.add(message);
      rendererErrors += 1;
      recordCrash("renderer-error", {
        message,
        stack: typeof item?.stack === "string" ? item.stack.slice(0, 8000) : undefined,
      });
    }),
  );

  void flushReports();
  flushTimer ??= setInterval(() => void flushReports(), FLUSH_EVERY_MS);
  flushTimer.unref?.();
}

export function disposeDesktopHealth(): void {
  if (flushTimer) clearInterval(flushTimer);
  flushTimer = null;
  // Quitting right after a crash the app saw: its dump must not come back as another one.
  if (absorbTimer) absorbDumps();
}
