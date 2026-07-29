import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app, safeStorage } from "electron";
import {
  atomicReplaceFile,
  emptyE2eeFoundationState,
  initializeE2eeDevice,
  validateE2eeFoundationState,
  type E2eeFoundationState,
} from "./e2ee-state-core.js";

const STATE_FILE = () =>
  join(app.getPath("userData"), "e2ee-foundation-state.bin");
let writes = Promise.resolve();

function requireSecureStorage(): void {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("E2EE_SECURE_STORAGE_UNAVAILABLE");
  }
}

async function readState(): Promise<E2eeFoundationState> {
  requireSecureStorage();
  try {
    const encrypted = await readFile(STATE_FILE());
    return validateE2eeFoundationState(
      JSON.parse(safeStorage.decryptString(encrypted)),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return emptyE2eeFoundationState();
    }
    throw error;
  }
}

async function writeState(state: E2eeFoundationState): Promise<void> {
  requireSecureStorage();
  const encoded = safeStorage.encryptString(JSON.stringify(state));
  await atomicReplaceFile(STATE_FILE(), encoded);
}

function mutate(
  update: (state: E2eeFoundationState) => E2eeFoundationState,
): Promise<void> {
  writes = writes.catch(() => undefined).then(async () => {
    await writeState(update(await readState()));
  });
  return writes;
}

export async function initializeE2eeFoundationState(input: {
  accountId: string;
  deviceId: string;
  deviceDirectoryVersion: string;
}): Promise<void> {
  return mutate((state) => initializeE2eeDevice(state, input));
}

export async function deleteLocalE2eeAccountState(
  accountId: string,
): Promise<void> {
  return mutate((state) => {
    const accounts = structuredClone(state.accounts);
    delete accounts[accountId];
    return { ...state, accounts };
  });
}

export async function getE2eeFoundationStorageStatus(): Promise<{
  storage: "uninitialized" | "ready" | "unavailable" | "corrupt";
  accountCount: number;
  deviceCount: number;
  pendingEnvelopeCount: number;
}> {
  if (!safeStorage.isEncryptionAvailable()) {
    return {
      storage: "unavailable",
      accountCount: 0,
      deviceCount: 0,
      pendingEnvelopeCount: 0,
    };
  }
  try {
    const state = await readState();
    const devices = Object.values(state.accounts).flatMap((value) =>
      Object.values(value),
    );
    return {
      storage: devices.length ? "ready" : "uninitialized",
      accountCount: Object.keys(state.accounts).length,
      deviceCount: devices.length,
      pendingEnvelopeCount: devices.reduce(
        (sum, device) => sum + device.outbox.length,
        0,
      ),
    };
  } catch {
    return {
      storage: "corrupt",
      accountCount: 0,
      deviceCount: 0,
      pendingEnvelopeCount: 0,
    };
  }
}
