import { randomUUID } from "node:crypto";
import {
  copyFile,
  mkdir,
  readFile,
  realpath,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  app,
  type BrowserWindow,
  type IpcMain,
  type IpcMainInvokeEvent,
  safeStorage,
} from "electron";
import { OFFLINE_CHANNELS } from "../ipc-channels.js";
import { isSafeStagedSourcePath, pathIsInsideRoot } from "./offline-path-guard.js";
import {
  clearOfflineAccount,
  emptyOfflineAccount,
  OFFLINE_ACCOUNT_BYTES,
  OFFLINE_ACCOUNT_LIMIT,
  OFFLINE_ATTACHMENT_LIMIT,
  OFFLINE_CACHE_LIMIT,
  OFFLINE_DRAFT_LIMIT,
  OFFLINE_OUTBOX_LIMIT,
  type OfflineAccountState,
  type OfflineAttachmentRecord,
  type OfflineCacheRecord,
  type OfflineDraftRecord,
  type OfflineOutboxRecord,
  type OfflineStoreState,
  recoverOfflineStore,
  validateAccountId,
  validateAttachment,
  validateCache,
  validateDraft,
  validateOutbox,
} from "./offline-store-core.js";
import { requireTrustedRenderer } from "./trusted-renderer.js";

const FILE = () => join(app.getPath("userData"), "offline-state.bin");
const TEMP_FILE = () => `${FILE()}.tmp`;
const STAGING_ROOT = () => join(app.getPath("userData"), "offline-staging");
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
  writes = writes
    .catch(() => undefined)
    .then(async () => {
      const state = await readState();
      update(state);
      await writeState(state);
    });
  return writes;
}

function account(state: OfflineStoreState, accountId: string): OfflineAccountState {
  if (!state.accounts[accountId] && Object.keys(state.accounts).length >= OFFLINE_ACCOUNT_LIMIT) {
    throw new Error("Offline account storage limit exceeded");
  }
  return (state.accounts[accountId] ??= emptyOfflineAccount());
}

function assertAccountSize(value: OfflineAccountState): void {
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > OFFLINE_ACCOUNT_BYTES) {
    throw new Error("Offline account storage limit exceeded");
  }
}

async function assertPathInsideRoot(candidate: string, root: string): Promise<string> {
  const resolvedRoot = await realpath(root).catch(async () => {
    await mkdir(root, { recursive: true });
    return realpath(root);
  });
  const resolved = await realpath(candidate);
  if (!pathIsInsideRoot(resolved, resolvedRoot)) {
    throw new Error("Path escapes offline staging root");
  }
  return resolved;
}

async function stageCopy(accountId: string, sourcePath: string, size: number): Promise<string> {
  const stagingDir = join(STAGING_ROOT(), accountId);
  await mkdir(stagingDir, { recursive: true });
  const stagingRoot = await realpath(STAGING_ROOT());
  const dest = resolve(stagingDir, randomUUID());
  const parent = await realpath(dirname(dest)).catch(async () => {
    await mkdir(dirname(dest), { recursive: true });
    return realpath(dirname(dest));
  });
  if (!pathIsInsideRoot(parent, stagingRoot) && parent !== stagingRoot) {
    throw new Error("Invalid staging destination");
  }
  await copyFile(sourcePath, dest);
  const info = await stat(dest);
  if (!info.isFile() || info.size !== size) {
    await unlink(dest).catch(() => undefined);
    throw new Error("Deferred attachment copy failed");
  }
  return assertPathInsideRoot(dest, STAGING_ROOT());
}

export function registerOfflineStoreHandlers(
  ipcMain: IpcMain,
  getWindow: () => BrowserWindow | null,
): void {
  const trust = (event: IpcMainInvokeEvent) => requireTrustedRenderer(event, getWindow);

  ipcMain.handle(OFFLINE_CHANNELS.LOAD, async (event, accountId: unknown) => {
    trust(event);
    validateAccountId(accountId);
    const current = (await readState()).accounts[accountId] ?? emptyOfflineAccount();
    return {
      drafts: current.drafts,
      outbox: current.outbox,
      cache: current.cache,
      attachments: await Promise.all(
        current.attachments.map(async ({ sourcePath, ...item }) => ({
          ...item,
          missing: !(await stat(sourcePath)
            .then((value) => value.isFile())
            .catch(() => false)),
        })),
      ),
    };
  });
  ipcMain.handle(OFFLINE_CHANNELS.PUT_DRAFT, (event, value: unknown) => {
    trust(event);
    validateDraft(value);
    return mutate((state) => {
      const current = account(state, value.accountId);
      current.drafts = [...current.drafts.filter((item) => item.key !== value.key), value].slice(
        -OFFLINE_DRAFT_LIMIT,
      );
      assertAccountSize(current);
    });
  });
  ipcMain.handle(
    OFFLINE_CHANNELS.DELETE_DRAFT,
    (event, value: { accountId?: unknown; key?: unknown }) => {
      trust(event);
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
  ipcMain.handle(OFFLINE_CHANNELS.PUT_OUTBOX, (event, value: unknown) => {
    trust(event);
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
        ...current.outbox.filter((item) => item.clientMessageId !== value.clientMessageId),
        value,
      ].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
      assertAccountSize(current);
    });
  });
  ipcMain.handle(
    OFFLINE_CHANNELS.DELETE_OUTBOX,
    (event, value: { accountId?: unknown; clientMessageId?: unknown }) => {
      trust(event);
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
  ipcMain.handle(OFFLINE_CHANNELS.PUT_CACHE, (event, value: unknown) => {
    trust(event);
    validateCache(value);
    return mutate((state) => {
      const current = account(state, value.accountId);
      current.cache = [value, ...current.cache.filter((item) => item.key !== value.key)].slice(
        0,
        OFFLINE_CACHE_LIMIT,
      );
      assertAccountSize(current);
    });
  });
  ipcMain.handle(
    OFFLINE_CHANNELS.STAGE_FILE,
    async (
      event,
      value: {
        accountId?: unknown;
        sourcePath?: unknown;
        name?: unknown;
        size?: unknown;
        type?: unknown;
      },
    ) => {
      trust(event);
      const accountId = value?.accountId;
      validateAccountId(accountId);
      if (
        typeof value.sourcePath !== "string" ||
        typeof value.name !== "string" ||
        !isSafeStagedSourcePath(value.sourcePath, value.name) ||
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
      const stagedPath = await stageCopy(accountId, value.sourcePath, value.size);
      const record: OfflineAttachmentRecord = {
        id: randomUUID(),
        accountId,
        name: value.name,
        size: value.size,
        type: value.type,
        sourcePath: stagedPath,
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
    async (event, value: { accountId?: unknown; id?: unknown }) => {
      trust(event);
      const accountId = value?.accountId;
      validateAccountId(accountId);
      if (typeof value.id !== "string" || value.id.length > 100) {
        throw new Error("Invalid deferred attachment id");
      }
      const record = (await readState()).accounts[accountId]?.attachments.find(
        (item) => item.id === value.id,
      );
      if (!record) throw new Error("Deferred attachment not found");
      const safePath = await assertPathInsideRoot(record.sourcePath, STAGING_ROOT());
      const info = await stat(safePath).catch(() => null);
      if (!info?.isFile() || info.size !== record.size) {
        throw new Error("MISSING_ATTACHMENT");
      }
      return {
        id: record.id,
        name: record.name,
        size: record.size,
        type: record.type,
        data: await readFile(safePath),
      };
    },
  );
  ipcMain.handle(
    OFFLINE_CHANNELS.DELETE_FILE,
    async (event, value: { accountId?: unknown; id?: unknown }) => {
      trust(event);
      const accountId = value?.accountId;
      validateAccountId(accountId);
      if (typeof value.id !== "string" || value.id.length > 100) {
        throw new Error("Invalid deferred attachment id");
      }
      let removePath: string | null = null;
      await mutate((state) => {
        const current = account(state, accountId);
        const found = current.attachments.find((item) => item.id === value.id);
        removePath = found?.sourcePath ?? null;
        current.attachments = current.attachments.filter((item) => item.id !== value.id);
      });
      if (removePath) {
        try {
          const safePath = await assertPathInsideRoot(removePath, STAGING_ROOT());
          await unlink(safePath).catch(() => undefined);
        } catch {
          /* ignore escape / missing */
        }
      }
    },
  );
  // Once the local core holds the cache, the copy here only takes room from drafts and the outbox.
  ipcMain.handle(OFFLINE_CHANNELS.CLEAR_CACHE, (event, accountId: unknown) => {
    trust(event);
    validateAccountId(accountId);
    return mutate((state) => {
      const current = state.accounts[accountId];
      if (current) current.cache = [];
    });
  });
  ipcMain.handle(OFFLINE_CHANNELS.CLEAR_ACCOUNT, (event, accountId: unknown) => {
    trust(event);
    validateAccountId(accountId);
    return mutate((state) => Object.assign(state, clearOfflineAccount(state, accountId)));
  });
}

export async function clearOfflineStoreForTests(): Promise<void> {
  await writes;
  await unlink(FILE()).catch(() => undefined);
}

export type { OfflineAccountState, OfflineCacheRecord, OfflineDraftRecord, OfflineOutboxRecord };
