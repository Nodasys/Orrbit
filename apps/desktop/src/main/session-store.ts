import { join } from "node:path";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { app, safeStorage, type IpcMain } from "electron";

/**
 * Persists the auth session (tokens, sessionId, and user) to disk in the app's
 * userData directory. When the OS supports it, the payload is encrypted with
 * Electron's safeStorage (backed by the OS keychain / credential store).
 * Otherwise it falls back to plaintext JSON (development convenience only).
 */

const SESSION_FILE = () => join(app.getPath("userData"), "orrbit-session.bin");

export const SESSION_CHANNELS = {
  GET: "session:get",
  SET: "session:set",
  CLEAR: "session:clear",
} as const;

async function readSession(): Promise<unknown | null> {
  try {
    const raw = await readFile(SESSION_FILE());
    let json: string;
    if (safeStorage.isEncryptionAvailable()) {
      json = safeStorage.decryptString(raw);
    } else {
      json = raw.toString("utf-8");
    }
    return JSON.parse(json);
  } catch {
    return null;
  }
}

async function writeSession(data: unknown): Promise<void> {
  const json = JSON.stringify(data);
  const buffer = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(json)
    : Buffer.from(json, "utf-8");
  await writeFile(SESSION_FILE(), buffer);
}

async function clearSession(): Promise<void> {
  try {
    await unlink(SESSION_FILE());
  } catch {
    /* file may not exist; ignore */
  }
}

export function registerSessionHandlers(ipcMain: IpcMain): void {
  ipcMain.handle(SESSION_CHANNELS.GET, () => readSession());
  ipcMain.handle(SESSION_CHANNELS.SET, (_event, data: unknown) => writeSession(data));
  ipcMain.handle(SESSION_CHANNELS.CLEAR, () => clearSession());
}
