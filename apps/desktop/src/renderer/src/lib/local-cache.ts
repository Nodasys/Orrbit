import type { DmMessageDTO, MessageDTO } from "@orrbit/shared";
import type { LocalCoreAccount } from "../../../preload/bridge-types.js";
import { useAuthStore } from "../store/auth.js";
import { config } from "./config.js";
import { offlineAccountId } from "./offline-account.js";

/**
 * What the app keeps to show at once: the latest messages of each conversation
 * and the workspace, channel and DM lists. It lives in the local core (Rust,
 * encrypted, in its own file) when this computer has it, otherwise in the older
 * offline store.
 *
 * The older store's copy moves to the core once per account, then that copy is
 * emptied: there it shared 5 MB with drafts and unsent messages.
 */
export type CacheKind = "channel" | "dm";

/** Latest messages kept per conversation: a screenful and more. */
export const CACHED_MESSAGES = 100;

/** Sent, and not set to disappear. */
export function keepChannelMessage(message: MessageDTO): boolean {
  if (message.temporary || message.clientTempId) return false;
  return !message.deliveryState || message.deliveryState === "sent";
}

export function keepDmMessage(message: DmMessageDTO): boolean {
  if (message.temporary || message.id.startsWith("temp-")) return false;
  return message.deliveryState !== "pending" && message.deliveryState !== "failed";
}

/** The last `CACHED_MESSAGES` kept messages of a list (oldest first). */
export function latestKept<T>(list: T[], keep: (item: T) => boolean): T[] {
  const out: T[] = [];
  for (let index = list.length - 1; index >= 0 && out.length < CACHED_MESSAGES; index -= 1) {
    const item = list[index]!;
    if (keep(item)) out.push(item);
  }
  return out.reverse();
}

interface Scope {
  account: LocalCoreAccount;
  /** The older offline store's name for the same account. */
  offlineId: string;
}

function currentScope(): Scope | null {
  const userId = useAuthStore.getState().user?.id;
  if (!userId) return null;
  return { account: { instance: config.apiUrl, userId }, offlineId: offlineAccountId(userId) };
}

function core() {
  const local = window.orrbit?.localCore;
  return local?.cacheGet && local.cachePut ? local : null;
}

function rowsOf<T>(payload: string): T[] | null {
  try {
    const rows: unknown = JSON.parse(payload);
    return Array.isArray(rows) ? (rows as T[]) : null;
  } catch {
    return null;
  }
}

const migrations = new Map<string, Promise<void>>();

async function migrate(scope: Scope): Promise<void> {
  const local = core()!;
  const stored = await window.orrbit.offline.load(scope.offlineId).catch(() => null);
  const items = stored?.cache ?? [];
  if (items.length === 0) return;
  for (const item of items) {
    // Never over a copy the core already has: it is newer.
    if (await local.cacheGet!(scope.account, item.key)) continue;
    await local.cachePut!(scope.account, {
      key: item.key,
      kind: item.kind,
      targetId: item.targetId,
      workspaceId: item.workspaceId ?? null,
      payload: JSON.stringify(item.messages),
    });
  }
  await window.orrbit.offline.clearCache?.(scope.offlineId);
}

/** Once per account and run; tried again later if the core was not ready. */
function migrated(scope: Scope): Promise<void> {
  const id = `${scope.account.instance}|${scope.account.userId}`;
  let running = migrations.get(id);
  if (!running) {
    running = migrate(scope).catch((error: unknown) => {
      migrations.delete(id);
      throw error;
    });
    migrations.set(id, running);
  }
  return running;
}

async function legacyRows<T>(scope: Scope, key: string): Promise<T[] | null> {
  const stored = await window.orrbit.offline.load(scope.offlineId).catch(() => null);
  const rows = stored?.cache.find((item) => item.key === key)?.messages;
  return Array.isArray(rows) ? (rows as T[]) : null;
}

/** The rows kept under `key` for the signed-in account, if any. */
export async function readCachedRows<T>(key: string): Promise<T[] | null> {
  const scope = currentScope();
  if (!scope) return null;
  const local = core();
  if (local) {
    try {
      await migrated(scope);
      const hit = await local.cacheGet!(scope.account, key);
      return hit ? rowsOf<T>(hit.payload) : null;
    } catch {
      // The core is not running: the older store still answers.
    }
  }
  return legacyRows<T>(scope, key);
}

/**
 * Keeps `rows` under `key`. Unchanged rows cost the core nothing on disk.
 * `coreOnly`: frequent writes skip the older store, which rewrites its whole file each time.
 */
export async function writeCachedRows(
  key: string,
  kind: CacheKind,
  targetId: string,
  rows: unknown[],
  workspaceId?: string | null,
  options: { coreOnly?: boolean } = {},
): Promise<void> {
  const scope = currentScope();
  if (!scope) return;
  const local = core();
  if (local) {
    try {
      await local.cachePut!(scope.account, {
        key,
        kind,
        targetId,
        workspaceId: workspaceId ?? null,
        payload: JSON.stringify(rows),
      });
      return;
    } catch {
      // Not running: keep it in the older store instead.
    }
  }
  if (options.coreOnly) return;
  await window.orrbit.offline
    .putCache({
      key,
      accountId: scope.offlineId,
      kind,
      targetId,
      workspaceId,
      updatedAt: new Date().toISOString(),
      messages: rows,
    })
    .catch(() => undefined);
}

/** Forgets cached pages (a conversation left or deleted). */
export async function dropCachedRows(keys: string[]): Promise<void> {
  const scope = currentScope();
  const local = core();
  if (!scope || !local?.cacheDrop || keys.length === 0) return;
  await local.cacheDrop(scope.account, keys).catch(() => undefined);
}

/** "Erase this computer's data" on sign-out: the core's index and cache go too. */
export async function forgetLocalAccount(userId: string): Promise<void> {
  await window.orrbit?.localCore
    ?.forget?.({ instance: config.apiUrl, userId })
    .catch(() => undefined);
}

export function resetLocalCacheForTests(): void {
  migrations.clear();
}
