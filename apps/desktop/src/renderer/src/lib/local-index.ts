import type { DmMessageDTO, MessageDTO } from "@orrbit/shared";
import type { LocalIndexMessage } from "../../../preload/bridge-types.js";
import { useAuthStore } from "../store/auth.js";
import { useChatStore } from "../store/chat.js";
import { useDmStore } from "../store/dm.js";
import { config } from "./config.js";

/**
 * Feeds the local core (Rust, on this computer) with every message the app shows,
 * so search answers at once and offline. It follows the message stores instead of
 * every place that loads messages: whatever reaches the screen gets indexed.
 * Temporary messages and system lines are never indexed; deleted ones are removed.
 */
const FLUSH_MS = 600;
const BATCH = 500;

const queue = new Map<string, LocalIndexMessage>();
const removals = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function bridge() {
  return window.orrbit?.localCore;
}

function bodyOf(content: string, attachments: { originalFilename: string }[]): string {
  const names = attachments.map((file) => file.originalFilename).filter(Boolean);
  return [content.trim(), ...names].filter(Boolean).join("\n");
}

export function channelMessageToIndex(
  message: MessageDTO,
  workspaceId: string | null,
): LocalIndexMessage | null {
  if (message.type === "system" || message.temporary || message.clientTempId) return null;
  if (message.deliveryState && message.deliveryState !== "sent") return null;
  const body = bodyOf(message.content, message.attachments ?? []);
  const createdAt = Date.parse(message.createdAt);
  if (!body || !Number.isFinite(createdAt)) return null;
  return {
    id: message.id,
    scope: message.parentId ? "thread" : "channel",
    scopeId: message.channelId,
    workspaceId,
    authorId: message.author?.id ?? null,
    authorName: message.author?.displayName ?? "",
    createdAt,
    body,
  };
}

export function dmMessageToIndex(message: DmMessageDTO): LocalIndexMessage | null {
  if (message.type === "system" || message.temporary || message.deletedAt) return null;
  const body = bodyOf(message.content, message.attachments ?? []);
  const createdAt = Date.parse(message.createdAt);
  if (!body || !Number.isFinite(createdAt)) return null;
  return {
    id: message.id,
    scope: "dm",
    scopeId: message.conversationId,
    workspaceId: null,
    authorId: message.senderId,
    authorName: message.sender?.displayName ?? message.sender?.username ?? "",
    createdAt,
    body,
  };
}

function schedule(): void {
  if (!flushTimer) flushTimer = setTimeout(() => void flush(), FLUSH_MS);
}

async function flush(): Promise<void> {
  flushTimer = null;
  const local = bridge();
  if (!local) {
    queue.clear();
    removals.clear();
    return;
  }
  const ids = [...removals].slice(0, BATCH);
  for (const id of ids) removals.delete(id);
  const batch = [...queue.values()].slice(0, BATCH);
  for (const item of batch) queue.delete(item.id);
  try {
    if (ids.length > 0) await local.remove(ids);
    if (batch.length > 0) await local.index(batch);
  } catch {
    // The core restarts on its own; what was lost will be indexed when seen again.
  }
  if (queue.size > 0 || removals.size > 0) schedule();
}

function enqueue(item: LocalIndexMessage | null): void {
  if (!item) return;
  removals.delete(item.id);
  queue.set(item.id, item);
  schedule();
}

/** Deleted messages: forget them here too. */
export function forgetLocalMessages(ids: string[]): void {
  for (const id of ids) {
    queue.delete(id);
    removals.add(id);
  }
  if (ids.length > 0) schedule();
}

/** New or changed messages between two versions of a store's per-conversation lists. */
function changedMessages<T extends { id: string }>(
  next: Record<string, T[]>,
  previous: Record<string, T[]>,
  visit: (message: T, key: string) => void,
): void {
  for (const [key, list] of Object.entries(next)) {
    const before = previous[key];
    if (list === before) continue;
    const known = new Set(before ?? []);
    for (const message of list) if (!known.has(message)) visit(message, key);
  }
}

let started = false;

/** Starts once per window. */
export function startLocalIndexer(): () => void {
  const local = bridge();
  if (!local || started) return () => undefined;
  started = true;

  let account: string | null = null;
  const openAccount = () => {
    const auth = useAuthStore.getState();
    const userId = auth.status === "authenticated" ? (auth.user?.id ?? null) : null;
    const next = userId ? `${config.apiUrl}|${userId}` : null;
    if (next === account) return;
    account = next;
    queue.clear();
    removals.clear();
    void local.open(userId ? { instance: config.apiUrl, userId } : null).catch(() => undefined);
    if (userId) indexEverythingLoaded();
  };

  const workspaceOf = new Map<string, string>();
  const rememberChannels = () => {
    for (const channel of useChatStore.getState().channels) {
      workspaceOf.set(channel.id, channel.workspaceId);
    }
  };

  const indexEverythingLoaded = () => {
    rememberChannels();
    for (const [channelId, list] of Object.entries(useChatStore.getState().messagesByChannel)) {
      for (const message of list) {
        enqueue(channelMessageToIndex(message, workspaceOf.get(channelId) ?? null));
      }
    }
    for (const list of Object.values(useDmStore.getState().messagesByConversation)) {
      for (const message of list) enqueue(dmMessageToIndex(message));
    }
  };

  openAccount();
  const stopAuth = useAuthStore.subscribe(openAccount);

  const stopChat = useChatStore.subscribe((state, previous) => {
    if (!account) return;
    if (state.channels !== previous.channels) rememberChannels();
    if (state.messagesByChannel === previous.messagesByChannel) return;
    changedMessages(state.messagesByChannel, previous.messagesByChannel, (message, channelId) =>
      enqueue(channelMessageToIndex(message, workspaceOf.get(channelId) ?? null)),
    );
  });

  const stopDm = useDmStore.subscribe((state, previous) => {
    if (!account || state.messagesByConversation === previous.messagesByConversation) return;
    changedMessages(state.messagesByConversation, previous.messagesByConversation, (message) => {
      const item = dmMessageToIndex(message);
      if (item) enqueue(item);
      // Deleted (or now hidden) messages leave the index.
      else if (message.deletedAt) forgetLocalMessages([message.id]);
    });
  });

  return () => {
    started = false;
    stopAuth();
    stopChat();
    stopDm();
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = null;
  };
}

/** Splits a snippet from the core into plain and matched parts. */
export function snippetParts(snippet: string): Array<{ text: string; match: boolean }> {
  const parts: Array<{ text: string; match: boolean }> = [];
  for (const [index, piece] of snippet.split(/[\u0002\u0003]/).entries()) {
    if (piece) parts.push({ text: piece, match: index % 2 === 1 });
  }
  return parts;
}
