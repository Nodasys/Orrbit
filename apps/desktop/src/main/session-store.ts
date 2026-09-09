import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  ORRBIT_API_COMPATIBILITY_VERSION,
  ORRBIT_DESKTOP_CAPABILITIES,
  ORRBIT_LOCAL_DATA_SCHEMA_VERSION,
  type UserDTO,
} from "@orrbit/shared";
import { app, type BrowserWindow, type IpcMain, safeStorage } from "electron";
import { SESSION_CHANNELS } from "../ipc-channels.js";
import { readInstanceConnectionSettings } from "./instance-connection.js";
import {
  type AuthTokens,
  isRecord,
  parseStored,
  parseTokens,
  parseUser,
  requiredString,
  type StoredSession,
} from "./session-vault-core.js";
import { trustedIpcHandler } from "./trusted-renderer.js";

const SESSION_FILE = () => join(app.getPath("userData"), "orrbit-session.bin");

interface AuthResult {
  user: UserDTO;
  tokens?: AuthTokens;
  emailVerificationRequired?: boolean;
  requires2fa?: boolean;
  challengeToken?: string;
  pendingApproval?: boolean;
  invitationWorkspaceId?: string;
}

let refreshInFlight: Promise<RendererSession | null> | null = null;
let writeQueue = Promise.resolve();

export interface RendererSession {
  user: UserDTO;
  accessToken: string | null;
  sessionId: string;
}

function secureStorageRequired(): void {
  if (!safeStorage.isEncryptionAvailable()) {
    const error = new Error("Secure Windows credential storage is unavailable");
    error.name = "SECURE_STORAGE_UNAVAILABLE";
    throw error;
  }
}

async function activeInstance() {
  const settings = await readInstanceConnectionSettings();
  const instance = settings.instances.find((item) => item.id === settings.activeInstanceId);
  if (!instance) throw new Error("No active Orrbit instance");
  const url = new URL(instance.apiBaseUrl);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Invalid Orrbit instance URL");
  return instance;
}

async function atomicWrite(session: StoredSession): Promise<void> {
  secureStorageRequired();
  const path = SESSION_FILE();
  const temporaryPath = `${path}.tmp`;
  const encrypted = safeStorage.encryptString(JSON.stringify(session));
  await mkdir(dirname(path), { recursive: true });
  try {
    await writeFile(temporaryPath, encrypted, { mode: 0o600 });
    const verified = parseStored(
      JSON.parse(safeStorage.decryptString(await readFile(temporaryPath))),
    );
    if (
      !verified ||
      verified.instanceId !== session.instanceId ||
      verified.sessionId !== session.sessionId ||
      verified.refreshToken !== session.refreshToken ||
      verified.user.id !== session.user.id
    ) {
      throw new Error("Secure credential verification failed");
    }
    await rename(temporaryPath, path);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}

function queueWrite(session: StoredSession): Promise<void> {
  writeQueue = writeQueue.then(
    () => atomicWrite(session),
    () => atomicWrite(session),
  );
  return writeQueue;
}

async function removeSession(): Promise<void> {
  try {
    await unlink(SESSION_FILE());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

async function readStored(): Promise<StoredSession | null> {
  let raw: Buffer;
  try {
    raw = await readFile(SESSION_FILE());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  secureStorageRequired();
  try {
    const decrypted = safeStorage.decryptString(raw);
    const current = parseStored(JSON.parse(decrypted));
    if (current) return current;
  } catch {
    // The legacy format may be encrypted or plaintext; migration validates it
    // against the server before replacing the source file.
  }
  try {
    return await migrateLegacy(raw);
  } catch {
    // Corrupt / undecryptable vault: clear and force a clean sign-in.
    await removeSession();
    return null;
  }
}

async function migrateLegacy(raw: Buffer): Promise<StoredSession | null> {
  let value: unknown;
  for (const text of [
    (() => {
      try {
        return safeStorage.decryptString(raw);
      } catch {
        return "";
      }
    })(),
    raw.toString("utf8"),
  ]) {
    try {
      value = JSON.parse(text);
      break;
    } catch {
      value = undefined;
    }
  }
  if (!isRecord(value) || !isRecord(value.tokens)) {
    throw new Error("Stored session is corrupt");
  }
  const instance = await activeInstance();
  const tokens = parseTokens(value.tokens);
  const user = parseUser(value.user);
  const rotated = await rotate(instance.apiBaseUrl, tokens.refreshToken);
  const migrated: StoredSession = {
    version: 2,
    instanceId: instance.id,
    refreshToken: rotated.refreshToken,
    sessionId: rotated.sessionId,
    user,
  };
  await queueWrite(migrated);
  return migrated;
}

async function jsonRequest<T>(apiBaseUrl: string, path: string, body: unknown): Promise<T> {
  if (JSON.stringify(body).length > 128_000) throw new Error("Request is too large");
  const response = await fetch(`${apiBaseUrl.replace(/\/+$/, "")}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-client-platform": "desktop",
      "x-client-version": app.getVersion(),
      "x-client-channel": "stable",
      "x-api-contract-version": String(ORRBIT_API_COMPATIBILITY_VERSION),
      "x-local-data-schema-version": String(ORRBIT_LOCAL_DATA_SCHEMA_VERSION),
      "x-client-capabilities": ORRBIT_DESKTOP_CAPABILITIES.join(","),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const parsed = (await response.json()) as { error?: { message?: string } };
      if (parsed.error?.message) message = parsed.error.message;
    } catch {
      // Keep the status-only error.
    }
    const error = new Error(message);
    error.name = `HTTP_${response.status}`;
    throw error;
  }
  return response.json() as Promise<T>;
}

async function rotate(apiBaseUrl: string, refreshToken: string): Promise<AuthTokens> {
  const result = await jsonRequest<{ tokens: unknown }>(apiBaseUrl, "/auth/refresh", {
    refreshToken,
  });
  return parseTokens(result.tokens);
}

async function saveAuthResult(
  instanceId: string,
  result: AuthResult,
): Promise<AuthResult | RendererSession> {
  const user = parseUser(result.user);
  if (!result.tokens) return { ...result, user };
  const tokens = parseTokens(result.tokens);
  await queueWrite({
    version: 2,
    instanceId,
    refreshToken: tokens.refreshToken,
    sessionId: tokens.sessionId,
    user,
  });
  return { user, accessToken: tokens.accessToken, sessionId: tokens.sessionId };
}

async function auth(path: string, input: unknown): Promise<AuthResult | RendererSession> {
  if (!isRecord(input)) throw new Error("Invalid authentication input");
  const instance = await activeInstance();
  const result = await jsonRequest<AuthResult>(instance.apiBaseUrl, path, input);
  return saveAuthResult(instance.id, result);
}

async function restore(): Promise<RendererSession | null> {
  const stored = await readStored();
  if (!stored) return null;
  const instance = await activeInstance();
  if (stored.instanceId !== instance.id) return null;
  try {
    return await refresh();
  } catch {
    return { user: stored.user, accessToken: null, sessionId: stored.sessionId };
  }
}

async function refresh(): Promise<RendererSession | null> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const stored = await readStored();
    if (!stored) return null;
    const instance = await activeInstance();
    if (stored.instanceId !== instance.id) return null;
    try {
      const tokens = await rotate(instance.apiBaseUrl, stored.refreshToken);
      const next = { ...stored, refreshToken: tokens.refreshToken, sessionId: tokens.sessionId };
      await queueWrite(next);
      return { user: next.user, accessToken: tokens.accessToken, sessionId: tokens.sessionId };
    } catch (error) {
      if (["HTTP_400", "HTTP_401", "HTTP_403"].includes((error as Error).name)) {
        await removeSession();
        return null;
      }
      throw error;
    }
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function updateUser(value: unknown): Promise<void> {
  const user = parseUser(value);
  const stored = await readStored();
  if (stored) await queueWrite({ ...stored, user });
}

async function logout(): Promise<void> {
  const stored = await readStored();
  if (stored) {
    try {
      const instance = await activeInstance();
      if (instance.id === stored.instanceId) {
        await jsonRequest(instance.apiBaseUrl, "/auth/logout", {
          refreshToken: stored.refreshToken,
        });
      }
    } catch {
      // Local logout must remain available while the instance is offline.
    }
  }
  await removeSession();
}

/**
 * Session IPC returns short-lived access tokens to the renderer for API/Socket auth.
 * Refresh tokens never leave main (safeStorage vault). Prefer narrowing access-token
 * exposure further via a main-process request proxy when networking can move safely.
 */
export function registerSessionHandlers(
  ipcMain: IpcMain,
  getWindow: () => BrowserWindow | null,
): void {
  const t = <A extends unknown[], R>(handler: (event: never, ...args: A) => R) =>
    trustedIpcHandler(getWindow, handler as never);

  ipcMain.handle(
    SESSION_CHANNELS.RESTORE,
    t(() => restore()),
  );
  ipcMain.handle(
    SESSION_CHANNELS.LOGIN,
    t((_e, input: unknown) => auth("/auth/login", input)),
  );
  ipcMain.handle(
    SESSION_CHANNELS.LOGIN_2FA,
    t((_e, input: unknown) => auth("/auth/login/2fa", input)),
  );
  ipcMain.handle(
    SESSION_CHANNELS.REGISTER,
    t((_e, input: unknown) => auth("/auth/register", input)),
  );
  ipcMain.handle(
    SESSION_CHANNELS.INSTALL_ADMIN,
    t(async (_e, input: unknown) => {
      if (!isRecord(input)) throw new Error("Invalid administrator input");
      const instance = await activeInstance();
      const response = await jsonRequest<{
        result: AuthResult & { installationSessionToken: string };
      }>(instance.apiBaseUrl, "/installation/administrator", input);
      const installationSessionToken = requiredString(
        response.result.installationSessionToken,
        "installation session",
      );
      const session = await saveAuthResult(instance.id, response.result);
      return { session, installationSessionToken };
    }),
  );
  ipcMain.handle(
    SESSION_CHANNELS.REFRESH,
    t(() => refresh()),
  );
  ipcMain.handle(
    SESSION_CHANNELS.UPDATE_USER,
    t((_e, user: unknown) => updateUser(user)),
  );
  ipcMain.handle(
    SESSION_CHANNELS.LOGOUT,
    t(() => logout()),
  );
  ipcMain.handle(
    SESSION_CHANNELS.CLEAR,
    t(() => removeSession()),
  );
}
