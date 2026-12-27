import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { redactSensitive } from "@orrbit/shared";
import { app, type BrowserWindow, type IpcMain, screen, session } from "electron";
import { RECOVERY_CHANNELS } from "../ipc-channels.js";
import { recordCrash } from "./desktop-health.js";
import { recoveryForLaunch, rendererRecoveryAction } from "./recovery-policy.js";
import { trustedIpcHandler } from "./trusted-renderer.js";

type ExitReason = "running" | "quit" | "restart" | "update" | "shutdown";

interface RecoveryEvent {
  at: string;
  kind: string;
  detail: unknown;
}

interface RecoveryState {
  version: 1;
  cleanExit: boolean;
  exitReason: ExitReason;
  startupFailures: number;
  lastStartedAt: string;
  /** Version of the last run, which may be gone after an update or rollback. */
  lastStartedVersion: string | null;
  lastHealthyAt: string | null;
  lastKnownGoodVersion: string | null;
  safeMode: boolean;
  safeModePersistent: boolean;
  rendererRecoveries: number;
  lastContext: {
    activeView: string | null;
    route: string | null;
    selection:
      | { kind: "channel"; id: string }
      | { kind: "conversation"; id: string }
      | { kind: "dm"; id: string | null }
      | null;
  };
  windowBounds: Electron.Rectangle | null;
  windowMaximized: boolean;
  events: RecoveryEvent[];
}

export interface RecoveryStatus extends RecoveryState {
  currentVersion: string;
}

let state: RecoveryState;
let quitReason: ExitReason = "running";
let healthyCallback: (() => void | Promise<void>) | null = null;
let fatalMonitorInstalled = false;

function recoveryPath(): string {
  return join(app.getPath("userData"), "recovery-state.json");
}

function defaults(): RecoveryState {
  return {
    version: 1,
    cleanExit: true,
    exitReason: "quit",
    startupFailures: 0,
    lastStartedAt: new Date().toISOString(),
    lastStartedVersion: null,
    lastHealthyAt: null,
    lastKnownGoodVersion: null,
    safeMode: false,
    safeModePersistent: false,
    rendererRecoveries: 0,
    lastContext: { activeView: null, route: null, selection: null },
    windowBounds: null,
    windowMaximized: false,
    events: [],
  };
}

function sanitize(value: unknown): RecoveryState {
  const base = defaults();
  if (!value || typeof value !== "object") return base;
  const candidate = value as Partial<RecoveryState>;
  const bounds = candidate.windowBounds;
  return {
    ...base,
    cleanExit: candidate.cleanExit !== false,
    exitReason: ["running", "quit", "restart", "update", "shutdown"].includes(
      String(candidate.exitReason),
    )
      ? (candidate.exitReason as ExitReason)
      : "quit",
    startupFailures: Number.isInteger(candidate.startupFailures)
      ? Math.max(0, Math.min(20, candidate.startupFailures!))
      : 0,
    lastStartedAt:
      typeof candidate.lastStartedAt === "string" ? candidate.lastStartedAt : base.lastStartedAt,
    lastStartedVersion:
      typeof candidate.lastStartedVersion === "string"
        ? candidate.lastStartedVersion.slice(0, 32)
        : null,
    lastHealthyAt: typeof candidate.lastHealthyAt === "string" ? candidate.lastHealthyAt : null,
    lastKnownGoodVersion:
      typeof candidate.lastKnownGoodVersion === "string" ? candidate.lastKnownGoodVersion : null,
    safeMode: candidate.safeMode === true,
    safeModePersistent: candidate.safeModePersistent === true,
    rendererRecoveries: Number.isInteger(candidate.rendererRecoveries)
      ? Math.max(0, Math.min(10, candidate.rendererRecoveries!))
      : 0,
    lastContext: {
      activeView:
        typeof candidate.lastContext?.activeView === "string"
          ? candidate.lastContext.activeView.slice(0, 100)
          : null,
      route:
        typeof candidate.lastContext?.route === "string"
          ? candidate.lastContext.route.slice(0, 100)
          : null,
      selection: sanitizeSelection(candidate.lastContext?.selection),
    },
    windowBounds:
      bounds &&
      [bounds.x, bounds.y, bounds.width, bounds.height].every(
        (item) => typeof item === "number" && Number.isFinite(item),
      )
        ? bounds
        : null,
    windowMaximized: candidate.windowMaximized === true,
    events: Array.isArray(candidate.events)
      ? candidate.events.slice(0, 50).map((item) => ({
          at: typeof item?.at === "string" ? item.at : new Date().toISOString(),
          kind: typeof item?.kind === "string" ? item.kind.slice(0, 100) : "unknown",
          detail: redactSensitive(item?.detail),
        }))
      : [],
  };
}

function readState(): RecoveryState {
  try {
    return sanitize(JSON.parse(readFileSync(recoveryPath(), "utf8")));
  } catch {
    return defaults();
  }
}

function persist(): void {
  const path = recoveryPath();
  const temporary = `${path}.tmp`;
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(temporary, JSON.stringify(state, null, 2), { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}

/** Recovery events that are also crash reports (kept locally, sent only with consent). */
const CRASH_KIND_OF: Record<string, Parameters<typeof recordCrash>[0]> = {
  "main-fatal": "main-fatal",
  "unhandled-rejection": "unhandled-rejection",
  "renderer-gone": "renderer-gone",
  "gpu-process-gone": "gpu-gone",
  "window-unresponsive": "window-unresponsive",
};

function event(kind: string, detail: unknown = null): void {
  const crashKind = CRASH_KIND_OF[kind];
  if (crashKind) recordCrash(crashKind, detail, { safeMode: state.safeMode });
  state.events = [
    { at: new Date().toISOString(), kind, detail: redactSensitive(detail) },
    ...state.events,
  ].slice(0, 50);
  persist();
}

function deleteGpuCaches(): void {
  const root = resolve(app.getPath("userData"));
  for (const name of ["GPUCache", "DawnCache"]) {
    const target = resolve(root, name);
    const nested = relative(root, target);
    if (!nested.startsWith("..") && !isAbsolute(nested) && existsSync(target)) {
      rmSync(target, { recursive: true, force: true });
    }
  }
}

/** Must run before app.ready so safe mode can change Chromium startup flags. */
export function prepareAppRecovery(): RecoveryStatus {
  state = readState();
  if (
    Number.isFinite(Date.parse(state.lastStartedAt)) &&
    Date.now() - Date.parse(state.lastStartedAt) > 7 * 24 * 60 * 60 * 1000
  ) {
    state.startupFailures = 0;
  }
  // The last run never reached a working window and did not close normally.
  const neverBecameHealthy =
    !state.cleanExit &&
    state.exitReason === "running" &&
    (!state.lastHealthyAt || Date.parse(state.lastHealthyAt) < Date.parse(state.lastStartedAt));
  const failedVersion = state.lastStartedVersion ?? app.getVersion();
  const launch = recoveryForLaunch({
    previousCleanExit: state.cleanExit,
    startupFailures: state.startupFailures,
    safeModeRequested: process.argv.includes("--safe-mode"),
  });
  state.startupFailures = launch.startupFailures;
  state.safeModePersistent =
    state.safeModePersistent || process.argv.includes("--safe-mode") || state.startupFailures >= 3;
  state.safeMode =
    process.argv.includes("--safe-mode-once") || state.safeModePersistent || launch.safeMode;
  state.cleanExit = false;
  state.exitReason = "running";
  state.lastStartedAt = new Date().toISOString();
  state.lastStartedVersion = app.getVersion();
  state.rendererRecoveries = 0;
  persist();
  if (neverBecameHealthy) {
    recordCrash(
      "startup-failure",
      { message: `Orrbit ${failedVersion} closed before its window was ready` },
      { safeMode: state.safeMode, appVersion: failedVersion },
    );
  }
  if (!fatalMonitorInstalled) {
    fatalMonitorInstalled = true;
    process.on("uncaughtExceptionMonitor", (error) => {
      try {
        event("main-fatal", error);
      } catch {
        // Never replace the original fatal error with report persistence.
      }
    });
    process.on("unhandledRejection", (reason) => {
      try {
        event("unhandled-rejection", reason);
      } catch {
        // Recovery state may itself be unavailable (for example, disk full).
      }
    });
  }

  if (state.safeMode) {
    app.disableHardwareAcceleration();
    app.commandLine.appendSwitch("disable-extensions");
    app.commandLine.appendSwitch("disable-gpu-compositing");
    deleteGpuCaches();
  }
  return getRecoveryStatus();
}

export function getRecoveryStatus(): RecoveryStatus {
  return { ...state, currentVersion: app.getVersion() };
}

export function markRecoveryExit(reason: Exclude<ExitReason, "running">): void {
  quitReason = reason;
  state.cleanExit = true;
  state.exitReason = reason;
  persist();
}

function safeBounds(): Electron.Rectangle | undefined {
  const bounds = state.windowBounds;
  if (!bounds) return undefined;
  const visible = screen.getAllDisplays().some((display) => {
    const area = display.workArea;
    return (
      bounds.x < area.x + area.width &&
      bounds.x + bounds.width > area.x &&
      bounds.y < area.y + area.height &&
      bounds.y + bounds.height > area.y
    );
  });
  return visible ? bounds : undefined;
}

export function attachRecoveryToWindow(win: BrowserWindow): void {
  const bounds = safeBounds();
  if (bounds) win.setBounds(bounds);
  if (state.windowMaximized) win.once("ready-to-show", () => win.maximize());
  let timer: ReturnType<typeof setTimeout> | null = null;
  const saveBounds = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      if (win.isDestroyed() || win.isMaximized() || win.isFullScreen()) return;
      state.windowBounds = win.getBounds();
      persist();
    }, 300);
  };
  win.on("move", saveBounds);
  win.on("resize", saveBounds);
  win.on("maximize", () => {
    state.windowMaximized = true;
    persist();
  });
  win.on("unmaximize", () => {
    state.windowMaximized = false;
    persist();
  });

  win.webContents.on("render-process-gone", (_event, details) => {
    if (details.reason === "clean-exit") return;
    state.rendererRecoveries += 1;
    event("renderer-gone", { reason: details.reason, exitCode: details.exitCode });
    if (
      rendererRecoveryAction(state.rendererRecoveries, state.safeMode) === "reload" &&
      !win.isDestroyed()
    ) {
      setTimeout(() => void win.webContents.reload(), 500);
      return;
    }
    relaunch("persistent");
  });
  win.on("unresponsive", () => event("window-unresponsive"));
  win.on("session-end", () => markRecoveryExit("shutdown"));
}

function relaunch(safeMode: false | "once" | "persistent"): void {
  markRecoveryExit("restart");
  const args = process.argv
    .slice(1)
    .filter((arg) => arg !== "--safe-mode" && arg !== "--safe-mode-once");
  if (safeMode === "persistent") args.push("--safe-mode");
  if (safeMode === "once") args.push("--safe-mode-once");
  app.relaunch({ args });
  app.exit(0);
}

async function markHealthy(context: unknown): Promise<RecoveryStatus> {
  if (context && typeof context === "object") {
    const value = context as { activeView?: unknown; route?: unknown; selection?: unknown };
    state.lastContext = {
      activeView: typeof value.activeView === "string" ? value.activeView.slice(0, 100) : null,
      route: typeof value.route === "string" ? value.route.slice(0, 100) : null,
      selection: sanitizeSelection(value.selection),
    };
  }
  state.startupFailures = 0;
  state.lastHealthyAt = new Date().toISOString();
  state.lastKnownGoodVersion = app.getVersion();
  event("startup-healthy", { version: app.getVersion(), safeMode: state.safeMode });
  await healthyCallback?.();
  return getRecoveryStatus();
}

export function registerRecoveryHandlers(
  ipcMain: IpcMain,
  onHealthy?: () => void | Promise<void>,
  getWindow?: () => BrowserWindow | null,
): void {
  healthyCallback = onHealthy ?? null;
  const guard = <A extends unknown[], R>(
    handler: (event: Electron.IpcMainInvokeEvent, ...args: A) => R,
  ) => (getWindow ? trustedIpcHandler(getWindow, handler) : handler);

  ipcMain.handle(
    RECOVERY_CHANNELS.GET,
    guard(() => getRecoveryStatus()),
  );
  ipcMain.handle(
    RECOVERY_CHANNELS.HEALTHY,
    guard((_event, context: unknown) => markHealthy(context)),
  );
  ipcMain.handle(
    RECOVERY_CHANNELS.SAVE_CONTEXT,
    guard((_event, context: unknown) => {
      if (!context || typeof context !== "object") throw new Error("Invalid recovery context");
      const value = context as { activeView?: unknown; route?: unknown; selection?: unknown };
      state.lastContext = {
        activeView: typeof value.activeView === "string" ? value.activeView.slice(0, 100) : null,
        route: typeof value.route === "string" ? value.route.slice(0, 100) : null,
        selection: sanitizeSelection(value.selection),
      };
      persist();
      return getRecoveryStatus();
    }),
  );
  ipcMain.handle(
    RECOVERY_CHANNELS.REPAIR_CACHES,
    guard(async () => {
      await session.defaultSession.clearCache();
      await session.defaultSession.clearStorageData({
        storages: ["serviceworkers", "cachestorage", "shadercache"],
      });
      deleteGpuCaches();
      event("caches-repaired");
      return { ok: true };
    }),
  );
  ipcMain.handle(
    RECOVERY_CHANNELS.RESTART_SAFE,
    guard(() => relaunch("persistent")),
  );
  ipcMain.handle(
    RECOVERY_CHANNELS.RESTART_SAFE_ONCE,
    guard(() => relaunch("once")),
  );
  ipcMain.handle(
    RECOVERY_CHANNELS.RESTART_NORMAL,
    guard(() => {
      state.startupFailures = 0;
      state.safeMode = false;
      state.safeModePersistent = false;
      persist();
      relaunch(false);
    }),
  );
  ipcMain.handle(
    RECOVERY_CHANNELS.QUIT,
    guard(() => app.quit()),
  );

  app.on("child-process-gone", (_event, details) => {
    if (details.type === "GPU" && details.reason !== "clean-exit") {
      event("gpu-process-gone", { reason: details.reason, exitCode: details.exitCode });
    }
  });
  app.on("before-quit", () => {
    if (quitReason === "running") markRecoveryExit("quit");
  });
}

function sanitizeSelection(value: unknown): RecoveryState["lastContext"]["selection"] {
  if (!value || typeof value !== "object") return null;
  const item = value as { kind?: unknown; id?: unknown };
  if (
    !["channel", "conversation", "dm"].includes(String(item.kind)) ||
    (item.kind === "dm"
      ? item.id !== null && typeof item.id !== "string"
      : typeof item.id !== "string")
  ) {
    return null;
  }
  return {
    ...(item.kind === "dm"
      ? { kind: "dm" as const, id: typeof item.id === "string" ? item.id.slice(0, 200) : null }
      : {
          kind: item.kind as "channel" | "conversation",
          id: (item.id as string).slice(0, 200),
        }),
  } as RecoveryState["lastContext"]["selection"];
}
