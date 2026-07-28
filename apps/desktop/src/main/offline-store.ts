import { mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { basename, dirname, isAbsolute, join } from "node:path";
import { app, safeStorage, type IpcMain } from "electron";
import { OFFLINE_CHANNELS } from "../ipc-channels.js";
import {
  OFFLINE_ACCOUNT_LIMIT,
  OFFLINE_ACCOUNT_BYTES,
  OFFLINE_ATTACHMENT_LIMIT,
  OFFLINE_CACHE_LIMIT,
  OFFLINE_DRAFT_LIMIT,
  OFFLINE_OUTBOX_LIMIT,
  emptyOfflineAccount,
  recoverOfflineStore,
  clearOfflineAccount,
  validateAccountId,
  validateAttachment,
  validateCache,
  validateDraft,
  validateOutbox,
  type OfflineAccountState,
  type OfflineAttachmentRecord,
  type OfflineCacheRecord,
  type OfflineDraftRecord,
  type OfflineOutboxRecord,
  type OfflineStoreState,
} from "./offline-store-core.js";

const FILE = () => join(app.getPath("userData"), "offline-state.bin");
const TEMP_FILE = () => `${FILE()}.tmp`;
let writes = Promise.resolve();

async function readState(): Promise<OfflineStoreState> {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("Secure Windows storage is unavailable; offline data was not opened");
  }
  let raw: Buffer;
  try {
    raw = await readFile(FILE());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return recoverOfflineStore(null);
    throw error;
  }
  try {
    return recoverOfflineStore(JSON.parse(safeStorage.decryptString(raw)));
  } catch {
    // One-time migration from the former plaintext fallback. Validate before
    // atomically replacing the source; corrupt data is never overwritten.
    const migrated = recoverOfflineStore(JSON.parse(raw.toString("utf8")));
    await writeState(migrated);
    return migrated;
  }
}

async function writeState(state: OfflineStoreState): Promise<void> {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("Secure Windows storage is unavailable; offline data was not saved");
  }
  const json = JSON.stringify(state);
  const buffer = safeStorage.encryptString(json);
  await mkdir(dirname(FILE()), { recursive: true });
  await writeFile(TEMP_FILE(), buffer);
  await rename(TEMP_FILE(), FILE());
}

function mutate(update: (state: OfflineStoreState) => void): Promise<void> {
  writes = writes.catch(() => undefined).then(async () => {
    const state = await readState();
    update(state);
    await writeState(state);
  });
  return writes;
}

function account(state: OfflineStoreState, accountId: string): OfflineAccountState {
  if (
    !state.accounts[accountId] &&
    Object.keys(state.accounts).length >= OFFLINE_ACCOUNT_LIMIT
  ) {
    throw new Error("Offline account storage limit exceeded");
  }
  return (state.accounts[accountId] ??= emptyOfflineAccount());
}

function assertAccountSize(value: OfflineAccountState): void {
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > OFFLINE_ACCOUNT_BYTES) {
    throw new Error("Offline account storage limit exceeded");
  }
}

export function registerOfflineStoreHandlers(ipcMain: IpcMain): void {
  ipcMain.handle(OFFLINE_CHANNELS.LOAD, async (_event, accountId: unknown) => {
    validateAccountId(accountId);
    const current = (await readState()).accounts[accountId] ?? emptyOfflineAccount();
    return {
      drafts: current.drafts,
      outbox: current.outbox,
      cache: current.cache,
      attachments: await Promise.all(
        current.attachments.map(async ({ sourcePath, ...item }) => ({
          ...item,
          missing: !(await stat(sourcePath).then((value) => value.isFile()).catch(() => false)),
        })),
      ),
    };
  });
  ipcMain.handle(OFFLINE_CHANNELS.PUT_DRAFT, (_event, value: unknown) => {
    validateDraft(value);
    return mutate((state) => {
      const current = account(state, value.accountId);
      current.drafts = [
        ...current.drafts.filter((item) => item.key !== value.key),
        value,
      ].slice(-OFFLINE_DRAFT_LIMIT);
      assertAccountSize(current);
    });
  });
  ipcMain.handle(
    OFFLINE_CHANNELS.DELETE_DRAFT,
    (_event, value: { accountId?: unknown; key?: unknown }) => {
      const accountId = value?.accountId;
      validateAccountId(accountId);
      if (typeof value?.key !== "string" || !value.key || value.key.length > 300) {
        throw new Error("Invalid offline draft key");
      }
      return mutate((state) => {
        const current = account(state, accountId);
        current.drafts = current.drafts.filter((item) => item.key !== value.key);
      });
    },
  );
  ipcMain.handle(OFFLINE_CHANNELS.PUT_OUTBOX, (_event, value: unknown) => {
    validateOutbox(value);
    return mutate((state) => {
      const current = account(state, value.accountId);
      const existing = current.outbox.some(
        (item) => item.clientMessageId === value.clientMessageId,
      );
      if (!existing && current.outbox.length >= OFFLINE_OUTBOX_LIMIT) {
        throw new Error("Offline outbox limit exceeded");
      }
      current.outbox = [
        ...current.outbox.filter(
          (item) => item.clientMessageId !== value.clientMessageId,
        ),
        value,
      ].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
      assertAccountSize(current);
    });
  });
  ipcMain.handle(
    OFFLINE_CHANNELS.DELETE_OUTBOX,
    (_event, value: { accountId?: unknown; clientMessageId?: unknown }) => {
      const accountId = value?.accountId;
      validateAccountId(accountId);
      if (
        typeof value?.clientMessageId !== "string" ||
        !value.clientMessageId.startsWith("temp-")
      ) {
        throw new Error("Invalid offline message id");
      }
      return mutate((state) => {
        const current = account(state, accountId);
        current.outbox = current.outbox.filter(
          (item) => item.clientMessageId !== value.clientMessageId,
        );
      });
    },
  );
  ipcMain.handle(OFFLINE_CHANNELS.PUT_CACHE, (_event, value: unknown) => {
    validateCache(value);
    return mutate((state) => {
      const current = account(state, value.accountId);
      current.cache = [
        value,
        ...current.cache.filter((item) => item.key !== value.key),
      ].slice(0, OFFLINE_CACHE_LIMIT);
      assertAccountSize(current);
    });
  });
  ipcMain.handle(
    OFFLINE_CHANNELS.STAGE_FILE,
    async (
      _event,
      value: {
        accountId?: unknown;
        sourcePath?: unknown;
        name?: unknown;
        size?: unknown;
        type?: unknown;
      },
    ) => {
      const accountId = value?.accountId;
      validateAccountId(accountId);
      if (
        typeof value.sourcePath !== "string" ||
        !isAbsolute(value.sourcePath) ||
        typeof value.name !== "string" ||
        !value.name ||
        value.name.length > 255 ||
        basename(value.sourcePath).toLowerCase() !== value.name.toLowerCase() ||
        typeof value.size !== "number" ||
        !Number.isSafeInteger(value.size) ||
        value.size < 0 ||
        value.size > 1024 * 1024 * 1024 ||
        typeof value.type !== "string" ||
        value.type.length > 200
      ) {
        throw new Error("Invalid deferred attachment");
      }
      const info = await stat(value.sourcePath);
      if (!info.isFile() || info.size !== value.size) {
        throw new Error("Deferred attachment source is unavailable");
      }
      const record: OfflineAttachmentRecord = {
        id: randomUUID(),
        accountId,
        name: value.name,
        size: value.size,
        type: value.type,
        sourcePath: value.sourcePath,
        createdAt: new Date().toISOString(),
      };
      validateAttachment(record);
      await mutate((state) => {
        const current = account(state, accountId);
        if (current.attachments.length >= OFFLINE_ATTACHMENT_LIMIT) {
          throw new Error("Deferred attachment limit exceeded");
        }
        current.attachments = [...current.attachments, record];
        assertAccountSize(current);
      });
      return { ...record, sourcePath: undefined, missing: false };
    },
  );
  ipcMain.handle(
    OFFLINE_CHANNELS.READ_FILE,
    async (_event, value: { accountId?: unknown; id?: unknown }) => {
      const accountId = value?.accountId;
      validateAccountId(accountId);
      if (typeof value.id !== "string" || value.id.length > 100) {
        throw new Error("Invalid deferred attachment id");
      }
      const record = (await readState()).accounts[accountId]?.attachments.find(
        (item) => item.id === value.id,
      );
      if (!record) throw new Error("Deferred attachment not found");
      const info = await stat(record.sourcePath).catch(() => null);
      if (!info?.isFile() || info.size !== record.size) {
        throw new Error("MISSING_ATTACHMENT");
      }
      return {
        id: record.id,
        name: record.name,
        size: record.size,
        type: record.type,
        data: await readFile(record.sourcePath),
      };
    },
  );
  ipcMain.handle(
    OFFLINE_CHANNELS.DELETE_FILE,
    (_event, value: { accountId?: unknown; id?: unknown }) => {
      const accountId = value?.accountId;
      validateAccountId(accountId);
      if (typeof value.id !== "string" || value.id.length > 100) {
        throw new Error("Invalid deferred attachment id");
      }
      return mutate((state) => {
        const current = account(state, accountId);
        current.attachments = current.attachments.filter(
          (item) => item.id !== value.id,
        );
      });
    },
  );
  ipcMain.handle(OFFLINE_CHANNELS.CLEAR_ACCOUNT, (_event, accountId: unknown) => {
    validateAccountId(accountId);
    return mutate((state) => Object.assign(state, clearOfflineAccount(state, accountId)));
  });
}

export async function clearOfflineStoreForTests(): Promise<void> {
  await writes;
  await unlink(FILE()).catch(() => undefined);
}

export type {
  OfflineAccountState,
  OfflineCacheRecord,
  OfflineDraftRecord,
  OfflineOutboxRecord,
};
