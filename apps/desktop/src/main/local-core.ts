import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { app, type BrowserWindow, type IpcMain, safeStorage } from "electron";
import { LOCAL_CORE_CHANNELS } from "../ipc-channels.js";
import type { LocalCoreStatus, LocalSearchResult } from "../preload/bridge-types.js";
import { diagnosticLog } from "./diagnostics.js";
import {
  localIndexFileName,
  parseHits,
  sanitizeCacheEntry,
  sanitizeCacheKey,
  sanitizeCacheKeys,
  sanitizeIds,
  sanitizeIndexBatch,
  sanitizeQuery,
} from "./local-core-core.js";
import { onMachineSettingsChanged } from "./machine-settings.js";
import { nativeHelperPath } from "./native-helper.js";
import { trustedIpcHandler } from "./trusted-renderer.js";

/**
 * The local core: the Rust helper (`orrbit-helper core`) keeps, encrypted on
 * this computer,
 * - a searchable copy of the messages the app has shown (local search, which
 *   people can switch off), and
 * - the latest pages of each conversation and the navigation, so the app shows
 *   them at once when it starts or opens a conversation, even offline.
 * The key is kept with Windows' own protection (safeStorage / DPAPI) and handed
 * to the helper on its stdin.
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
/** Local search (the index). The cache does not depend on it. */
let searchEnabled = true;
let account: { file: string } | null = null;
let opened: string | null = null;
let opening: Promise<boolean> | null = null;
/**
 * The account whose data was just erased (signing out). Writes still on their way from
 * the window must not bring it back; it is written to again once it is opened anew.
 */
let erased: string | null = null;
let failures = 0;
let restartTimer: NodeJS.Timeout | null = null;
let status: LocalCoreStatus = {
  available: false,
  enabled: true,
  open: false,
  messages: 0,
  conversations: 0,
  bytes: 0,
  cacheEntries: 0,
  cacheBytes: 0,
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
    if (code === 0) return;
    const delay = RESTART_DELAYS_MS[Math.min(failures, RESTART_DELAYS_MS.length - 1)]!;
    failures += 1;
    diagnosticLog("warn", "local-core-exited", { code, retryInMs: delay });
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (account) void ensureOpen().catch(() => undefined);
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
    cacheEntries: count(value.cacheEntries),
    cacheBytes: count(value.cacheBytes),
  });
}

/** Opens the current account's files in the helper (once per process start). */
function ensureOpen(): Promise<boolean> {
  if (!account) return Promise.resolve(false);
  if (opened === account.file && child) return Promise.resolve(true);
  // Requests arriving together share one open.
  opening ??= (async () => {
    try {
      const key = await loadKey();
      if (!key) {
        publish({ available: false });
        return false;
      }
      const file = account?.file;
      if (!file) return false;
      const answer = await call("open", { path: join(DIR(), file), key });
      opened = file;
      failures = 0;
      applyStats(answer.stats);
      publish({ open: true });
      if (answer.reset === true) diagnosticLog("info", "local-core-reset");
      return true;
    } finally {
      opening = null;
    }
  })();
  return opening.then((ok) => ok && opened === account?.file);
}

/** The index file of the account a request names. */
function fileOf(value: unknown): string | null {
  const input = (value ?? {}) as { instance?: unknown; userId?: unknown };
  return typeof input.instance === "string" && typeof input.userId === "string"
    ? localIndexFileName(input.instance, input.userId)
    : null;
}

/**
 * Opens the files of the account a request names. When nothing is open yet that
 * account is opened; another account's files are never answered from.
 */
async function requireAccount(value: unknown): Promise<void> {
  const file = fileOf((value as { account?: unknown } | null)?.account);
  if (!file) throw new Error("local core: no account");
  if (!account) account = { file };
  if (account.file !== file) throw new Error("local core: another account is open");
  if (!(await ensureOpen())) throw new Error("local core unavailable");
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
  searchEnabled = options.enabled;
  status = { ...status, enabled: searchEnabled, available: Boolean(nativeHelperPath()) };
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
      const file = fileOf(value);
      if (!file) {
        // Signed out: let the helper save and stop until the next account.
        account = null;
        close();
        return status;
      }
      if (file === erased && account?.file !== file) erased = null;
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
      if (!searchEnabled || messages.length === 0 || account?.file === erased) return 0;
      if (!(await ensureOpen())) return 0;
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
      if (!searchEnabled || !query || !(await ensureOpen())) return { hits: [], tookMs: 0 };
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
      if (await ensureOpen().catch(() => false)) await call("clearSearch");
      publish({ messages: 0, conversations: 0, bytes: 0 });
      return status;
    }),
  );

  // "Sign out and erase this computer's data": the index and the cache go.
  ipcMain.handle(
    LOCAL_CORE_CHANNELS.FORGET,
    handle(async (_event, value: unknown) => {
      await requireAccount(value);
      erased = account?.file ?? null;
      await call("clear");
      publish({ messages: 0, conversations: 0, bytes: 0, cacheEntries: 0, cacheBytes: 0 });
      return status;
    }),
  );

  ipcMain.handle(
    LOCAL_CORE_CHANNELS.CACHE_GET,
    handle(async (_event, value: unknown) => {
      const key = sanitizeCacheKey((value as { key?: unknown } | null)?.key);
      if (!key) return null;
      await requireAccount(value);
      const answer = await call("cacheGet", { key });
      return typeof answer.payload === "string"
        ? {
            payload: answer.payload,
            updatedAt: typeof answer.updatedAt === "number" ? answer.updatedAt : 0,
          }
        : null;
    }),
  );

  ipcMain.handle(
    LOCAL_CORE_CHANNELS.CACHE_PUT,
    handle(async (_event, value: unknown) => {
      const entry = sanitizeCacheEntry((value as { entry?: unknown } | null)?.entry);
      if (!entry) return false;
      await requireAccount(value);
      if (account?.file === erased) return false;
      const answer = await call("cachePut", { entry });
      return answer.changed === true;
    }),
  );

  ipcMain.handle(
    LOCAL_CORE_CHANNELS.CACHE_DROP,
    handle(async (_event, value: unknown) => {
      const keys = sanitizeCacheKeys((value as { keys?: unknown } | null)?.keys);
      if (keys.length === 0) return 0;
      await requireAccount(value);
      const answer = await call("cacheDrop", { keys });
      return typeof answer.dropped === "number" ? answer.dropped : 0;
    }),
  );

  ipcMain.handle(
    LOCAL_CORE_CHANNELS.CACHE_CLEAR,
    handle(async (_event, value: unknown) => {
      await requireAccount(value);
      await call("clearCache");
      publish({ cacheEntries: 0, cacheBytes: 0 });
      return status;
    }),
  );

  stopSettings = onMachineSettingsChanged((next) => {
    const wanted = next.localSearchEnabled !== false;
    if (wanted === searchEnabled) return;
    searchEnabled = wanted;
    publish({ enabled: searchEnabled });
    if (!searchEnabled) {
      // Switched off: forget everything this computer had indexed. The cache stays.
      void (async () => {
        if (opened) await call("clearSearch").catch(() => undefined);
        publish({ messages: 0, conversations: 0, bytes: 0 });
      })();
    }
  });
}

export function disposeLocalCore(): void {
  stopSettings?.();
  stopSettings = null;
  close();
}
