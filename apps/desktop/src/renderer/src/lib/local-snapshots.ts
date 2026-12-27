import type { DmConversationDetailDTO } from "@orrbit/shared";
import { useAuthStore } from "../store/auth.js";
import { useChatStore } from "../store/chat.js";
import { useDmStore } from "../store/dm.js";
import { keepChannelMessage, keepDmMessage, latestKept, writeCachedRows } from "./local-cache.js";

/**
 * Keeps the latest page of every conversation the app has shown on this
 * computer, as it is now: messages that arrived, were edited or deleted while
 * it was open included. Next time the conversation (or the app) opens, it shows
 * at once, even offline, then catches up with the server.
 *
 * Messages still being sent and disappearing messages are never kept.
 */
const FLUSH_MS = 1_500;

let started = false;

/** Starts once per window. */
export function startLocalSnapshots(): () => void {
  if (started || !window.orrbit?.localCore?.cachePut) return () => undefined;
  started = true;

  const channels = new Set<string>();
  const conversations = new Set<string>();
  const details = new Map<string, DmConversationDetailDTO>();
  const workspaceOf = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let account = useAuthStore.getState().user?.id ?? null;

  const schedule = () => {
    timer ??= setTimeout(() => void flush(), FLUSH_MS);
  };

  const flush = async () => {
    timer = null;
    const chat = useChatStore.getState();
    const dm = useDmStore.getState();
    const writes: Promise<void>[] = [];
    for (const channelId of channels) {
      // A page of older history (after a jump) is not the latest page.
      if (chat.historyWindowByChannel[channelId]) continue;
      const rows = latestKept(chat.messagesByChannel[channelId] ?? [], keepChannelMessage);
      if (rows.length === 0) continue;
      writes.push(
        writeCachedRows(
          `messages:channel:${channelId}`,
          "channel",
          channelId,
          rows,
          workspaceOf.get(channelId) ?? null,
          { coreOnly: true },
        ),
      );
    }
    for (const conversationId of conversations) {
      const detail = details.get(conversationId);
      const rows = latestKept(dm.messagesByConversation[conversationId] ?? [], keepDmMessage);
      if (!detail || rows.length === 0) continue;
      // Same shape the DM store reads back: the conversation first, then its messages.
      writes.push(
        writeCachedRows(
          `messages:dm:${conversationId}`,
          "dm",
          conversationId,
          [detail, ...rows],
          null,
          { coreOnly: true },
        ),
      );
    }
    channels.clear();
    conversations.clear();
    await Promise.all(writes).catch(() => undefined);
  };

  const stopAuth = useAuthStore.subscribe((state) => {
    const next = state.status === "authenticated" ? (state.user?.id ?? null) : null;
    if (next === account) return;
    // Another account (or none): nothing pending belongs to it.
    account = next;
    channels.clear();
    conversations.clear();
    details.clear();
  });

  const stopChat = useChatStore.subscribe((state, previous) => {
    if (!account) return;
    if (state.channels !== previous.channels) {
      for (const channel of state.channels) workspaceOf.set(channel.id, channel.workspaceId);
    }
    if (state.messagesByChannel === previous.messagesByChannel) return;
    for (const [channelId, list] of Object.entries(state.messagesByChannel)) {
      if (list !== previous.messagesByChannel[channelId]) channels.add(channelId);
    }
    if (channels.size > 0) schedule();
  });

  const stopDm = useDmStore.subscribe((state, previous) => {
    if (!account) return;
    const detail = state.activeDetail;
    if (detail && detail !== previous.activeDetail) {
      details.set(detail.id, detail);
      conversations.add(detail.id);
    }
    if (state.messagesByConversation !== previous.messagesByConversation) {
      for (const [conversationId, list] of Object.entries(state.messagesByConversation)) {
        if (list !== previous.messagesByConversation[conversationId]) {
          conversations.add(conversationId);
        }
      }
    }
    if (conversations.size > 0) schedule();
  });

  // Whatever is left goes out before the window closes.
  const onHide = () => {
    if (timer) {
      clearTimeout(timer);
      void flush();
    }
  };
  window.addEventListener("pagehide", onHide);

  return () => {
    started = false;
    stopAuth();
    stopChat();
    stopDm();
    window.removeEventListener("pagehide", onHide);
    if (timer) clearTimeout(timer);
    timer = null;
  };
}
