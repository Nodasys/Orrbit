import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { app, type BrowserWindow, type IpcMain, safeStorage } from "electron";
import { LOCAL_CORE_CHANNELS } from "../ipc-channels.js";
import type { LocalCoreStatus, LocalSearchResult } from "../preload/bridge-types.js";
import { diagnosticLog } from "./diagnostics.js";
import {
  localIndexFileName,
  parseHits,
  sanitizeIds,
  sanitizeIndexBatch,
  sanitizeQuery,
} from "./local-core-core.js";
import { onMachineSettingsChanged } from "./machine-settings.js";
import { nativeHelperPath } from "./native-helper.js";
import { trustedIpcHandler } from "./trusted-renderer.js";

/**
 * The local core: the Rust helper (`orrbit-helper core`) keeps an encrypted,
 * searchable copy of the messages this computer has shown. Search answers in a
 * few milliseconds and works offline. The key is kept with Windows' own
 * protection (safeStorage / DPAPI) and handed to the helper on its stdin.
 */
const DIR = () => join(app.getPath("userData"), "local-core");
const KEY_FILE = () => join(DIR(), "key.bin");
const REQUEST_TIMEOUT_MS = 15_000;
const RESTART_DELAYS_MS = [2_000, 10_000, 60_000];

interface Pending {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

let child: ChildProcess | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();
let enabled = true;
let account: { file: string } | null = null;
let opened: string | null = null;
let failures = 0;
let restartTimer: NodeJS.Timeout | null = null;
let status: LocalCoreStatus = {
  available: false,
  enabled: true,
  open: false,
  messages: 0,
  conversations: 0,
  bytes: 0,
};
let getWindow: () => BrowserWindow | null = () => null;
let stopSettings: (() => void) | null = null;

function publish(next: Partial<LocalCoreStatus>): void {
  status = { ...status, ...next };
  const win = getWindow();
  if (win && !win.isDestroyed()) win.webContents.send(LOCAL_CORE_CHANNELS.CHANGED, status);
}

async function loadKey(): Promise<string | null> {
  if (!safeStorage.isEncryptionAvailable()) return null;
  try {
    const hex = safeStorage.decryptString(await readFile(KEY_FILE()));
    if (/^[0-9a-f]{64}$/.test(hex)) return hex;
  } catch {
    // Missing or unreadable (another Windows account, reinstalled system): start over.
  }
  const hex = randomBytes(32).toString("hex");
  await mkdir(DIR(), { recursive: true });
  await writeFile(KEY_FILE(), safeStorage.encryptString(hex));
  return hex;
}

function failAll(error: Error): void {
  for (const [id, entry] of pending) {
    clearTimeout(entry.timer);
    entry.reject(error);
    pending.delete(id);
  }
}

function start(): ChildProcess | null {
  if (child) return child;
  const helper = nativeHelperPath();
  if (!helper) {
    publish({ available: false });
    return null;
  }
  const proc = spawn(helper, ["core"], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  child = proc;
  opened = null;
  const lines = createInterface({ input: proc.stdout! });
  lines.on("line", (line) => {
    let answer: Record<string, unknown>;
    try {
      answer = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return;
    }
    const entry = typeof answer.id === "number" ? pending.get(answer.id) : undefined;
    if (!entry) return;
    pending.delete(answer.id as number);
    clearTimeout(entry.timer);
    if (answer.ok === true) entry.resolve(answer);
    else
      entry.reject(new Error(typeof answer.error === "string" ? answer.error : "local core error"));
  });
  proc.stderr?.on("data", (chunk) =>
    diagnosticLog("warn", "local-core-stderr", { message: String(chunk).slice(0, 300) }),
  );
  proc.stdin?.on("error", () => undefined);
  proc.once("error", (error) => {
    diagnosticLog("warn", "local-core-error", { message: error.message });
    if (proc.pid === undefined) proc.emit("exit", -1, null);
  });
  proc.once("exit", (code) => {
    lines.close();
    if (child === proc) child = null;
    opened = null;
    failAll(new Error("local core stopped"));
    publish({ open: false });
    if (!enabled || code === 0) return;
    const delay = RESTART_DELAYS_MS[Math.min(failures, RESTART_DELAYS_MS.length - 1)]!;
    failures += 1;
    diagnosticLog("warn", "local-core-exited", { code, retryInMs: delay });
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (enabled && account) void ensureOpen().catch(() => undefined);
    }, delay);
  });
  publish({ available: true });
  return proc;
}

function call(op: string, body: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const proc = start();
  if (!proc?.stdin) return Promise.reject(new Error("local core unavailable"));
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`local core timed out (${op})`));
    }, REQUEST_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    proc.stdin!.write(`${JSON.stringify({ ...body, id, op })}\n`);
  });
}

function applyStats(stats: unknown): void {
  if (!stats || typeof stats !== "object") return;
  const value = stats as Record<string, unknown>;
  const count = (field: unknown) => (typeof field === "number" ? field : 0);
  publish({
    messages: count(value.messages),
    conversations: count(value.conversations),
    bytes: count(value.bytes),
  });
}

/** Opens the current account's index in the helper (once per process start). */
async function ensureOpen(): Promise<boolean> {
  if (!enabled || !account) return false;
  if (opened === account.file && child) return true;
  const key = await loadKey();
  if (!key) {
    publish({ available: false });
    return false;
  }
  const file = account.file;
  const answer = await call("open", { path: join(DIR(), file), key });
  opened = file;
  failures = 0;
  applyStats(answer.stats);
  publish({ open: true });
  if (answer.reset === true) diagnosticLog("info", "local-core-reset");
  return true;
}

function close(): void {
  if (restartTimer) clearTimeout(restartTimer);
  restartTimer = null;
  const proc = child;
  child = null;
  opened = null;
  // Ending stdin makes the helper save and exit on its own, even after we quit.
  proc?.stdin?.end();
  failAll(new Error("local core closed"));
  publish({ open: false });
}

async function refreshStats(): Promise<void> {
  if (!(await ensureOpen())) return;
  applyStats(await call("stats"));
}

export function registerLocalCore(
  ipcMain: IpcMain,
  options: { getWindow: () => BrowserWindow | null; enabled: boolean },
): void {
  getWindow = options.getWindow;
  enabled = options.enabled;
  status = { ...status, enabled, available: Boolean(nativeHelperPath()) };
  const handle = <Args extends unknown[], Result>(
    handler: (event: Electron.IpcMainInvokeEvent, ...args: Args) => Result,
  ) => trustedIpcHandler(options.getWindow, handler);

  ipcMain.handle(
    LOCAL_CORE_CHANNELS.STATUS,
    handle(() => status),
  );

  ipcMain.handle(
    LOCAL_CORE_CHANNELS.OPEN,
    handle(async (_event, value: unknown) => {
      const input = (value ?? {}) as { instance?: unknown; userId?: unknown };
      const file =
        typeof input.instance === "string" && typeof input.userId === "string"
          ? localIndexFileName(input.instance, input.userId)
          : null;
      if (!file) {
        // Signed out: let the helper save and stop until the next account.
        account = null;
        close();
        return status;
      }
      if (account?.file !== file) close();
      account = { file };
      await ensureOpen().catch((error) =>
        diagnosticLog("warn", "local-core-open-failed", { message: String(error) }),
      );
      return status;
    }),
  );

  ipcMain.handle(
    LOCAL_CORE_CHANNELS.INDEX,
    handle(async (_event, value: unknown) => {
      const messages = sanitizeIndexBatch(value);
      if (messages.length === 0 || !(await ensureOpen())) return 0;
      const answer = await call("index", { messages });
      return typeof answer.stored === "number" ? answer.stored : 0;
    }),
  );

  ipcMain.handle(
    LOCAL_CORE_CHANNELS.REMOVE,
    handle(async (_event, value: unknown) => {
      const ids = sanitizeIds(value);
      if (ids.length === 0 || !(await ensureOpen())) return 0;
      const answer = await call("remove", { ids });
      return typeof answer.removed === "number" ? answer.removed : 0;
    }),
  );

  ipcMain.handle(
    LOCAL_CORE_CHANNELS.SEARCH,
    handle(async (_event, value: unknown): Promise<LocalSearchResult> => {
      const query = sanitizeQuery(value);
      if (!query || !(await ensureOpen())) return { hits: [], tookMs: 0 };
      const answer = await call("search", { query });
      return {
        hits: parseHits(answer.hits),
        tookMs: typeof answer.tookMs === "number" ? answer.tookMs : 0,
      };
    }),
  );

  ipcMain.handle(
    LOCAL_CORE_CHANNELS.REFRESH,
    handle(async () => {
      await refreshStats().catch(() => undefined);
      return status;
    }),
  );

  ipcMain.handle(
    LOCAL_CORE_CHANNELS.CLEAR,
    handle(async () => {
      if (await ensureOpen().catch(() => false)) await call("clear");
      publish({ messages: 0, conversations: 0, bytes: 0 });
      return status;
    }),
  );

  stopSettings = onMachineSettingsChanged((next) => {
    const wanted = next.localSearchEnabled !== false;
    if (wanted === enabled) return;
    enabled = wanted;
    publish({ enabled });
    if (!enabled) {
      // Switched off: forget everything this computer had indexed, then stop.
      void (async () => {
        if (opened) await call("clear").catch(() => undefined);
        close();
        await rm(DIR(), { recursive: true, force: true }).catch(() => undefined);
        publish({ messages: 0, conversations: 0, bytes: 0 });
      })();
    } else if (account) {
      void ensureOpen().catch(() => undefined);
    }
  });
}

export function disposeLocalCore(): void {
  stopSettings?.();
  stopSettings = null;
  close();
}
