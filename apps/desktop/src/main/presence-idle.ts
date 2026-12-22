import { BrowserWindow, type IpcMain, powerMonitor } from "electron";
import { PRESENCE_IDLE_CHANNELS } from "../ipc-channels.js";

export { PRESENCE_IDLE_CHANNELS } from "../ipc-channels.js";

export type ActivityLevel = "active" | "idle";

/** Five minutes without touching the mouse or keyboard anywhere on the computer. */
const IDLE_AFTER_SECONDS = 300;
/** Checking is a single system call; while away, check often so coming back is seen at once. */
const CHECK_ACTIVE_MS = 15_000;
const CHECK_IDLE_MS = 2_000;

let level: ActivityLevel = "active";
let locked = false;
let suspended = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let registered = false;

function readSystemIdleSeconds(): number {
  try {
    return powerMonitor.getSystemIdleTime();
  } catch {
    return 0;
  }
}

function publish(next: ActivityLevel): void {
  if (next === level) return;
  level = next;
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(PRESENCE_IDLE_CHANNELS.CHANGED, next);
  }
}

function evaluate(): void {
  const away = locked || suspended || readSystemIdleSeconds() >= IDLE_AFTER_SECONDS;
  publish(away ? "idle" : "active");
}

function schedule(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(
    () => {
      evaluate();
      schedule();
    },
    level === "idle" ? CHECK_IDLE_MS : CHECK_ACTIVE_MS,
  );
  timer.unref?.();
}

function refresh(): void {
  evaluate();
  schedule();
}

/**
 * One place decides whether the person is at their computer: input anywhere on
 * the system counts, not only inside Orrbit, and a locked or sleeping computer
 * means away straight away.
 */
export function registerPresenceIdle(ipcMain: IpcMain): void {
  if (registered) return;
  registered = true;

  ipcMain.handle(PRESENCE_IDLE_CHANNELS.GET_SYSTEM_IDLE_TIME, () => readSystemIdleSeconds());
  ipcMain.handle(PRESENCE_IDLE_CHANNELS.GET_ACTIVITY, () => level);

  powerMonitor.on("lock-screen", () => {
    locked = true;
    refresh();
  });
  powerMonitor.on("unlock-screen", () => {
    locked = false;
    refresh();
  });
  powerMonitor.on("suspend", () => {
    suspended = true;
    refresh();
  });
  powerMonitor.on("resume", () => {
    suspended = false;
    refresh();
  });

  refresh();
}

export function disposePresenceIdle(): void {
  if (timer) clearTimeout(timer);
  timer = null;
}
