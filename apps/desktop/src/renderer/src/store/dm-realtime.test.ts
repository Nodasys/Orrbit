import assert from "node:assert/strict";
import test from "node:test";
import type { DmMessageDTO } from "@orrbit/shared";
import { mergeDmMessages, shouldIncrementDmUnread } from "./dm-realtime-core.js";

function message(id: string, sequence: string, clientMessageId?: string): DmMessageDTO {
  return {
    id,
    conversationId: "conversation",
    senderId: "sender",
    sender: null,
    type: "text",
    systemKind: null,
    content: id,
    replyTo: null,
    parentId: null,
    clientMessageId: clientMessageId ?? null,
    sequence,
    deletedAt: null,
    deletedForEveryone: false,
    hiddenForMe: false,
    editedAt: null,
    revisionCount: 0,
    version: 1,
    createdAt: `2026-07-31T00:00:0${sequence}.000Z`,
    reactions: [],
    attachments: [],
    quotations: [],
    forward: null,
    thread: null,
    savedByMe: false,
    pinnedByMe: false,
  };
}

test("DM realtime events remain chronological and deduplicate notification reconciliation", () => {
  const first = message("first", "1");
  const second = message("second", "2");
  assert.deepEqual(
    mergeDmMessages([first], [second, first]).map((item) => item.id),
    ["first", "second"],
  );
});

test("persisted DM events reconcile the optimistic client message", () => {
  const optimistic = {
    ...message("temp-id", "2", "client-id"),
    deliveryState: "pending" as const,
  };
  const persisted = message("server-id", "2", "client-id");
  const result = mergeDmMessages([optimistic], [persisted]);
  assert.deepEqual(
    result.map((item) => item.id),
    ["server-id"],
  );
  assert.equal(result[0]?.deliveryState, "sent");
});

test("notification and WebSocket delivery deduplicate messages and unread counts in either order", () => {
  const incoming = message("incoming", "1");
  const receive = (state: { messages: DmMessageDTO[]; unread: number }) => {
    const wasPresent = state.messages.some((item) => item.id === incoming.id);
    return {
      messages: mergeDmMessages(state.messages, [incoming]),
      unread:
        state.unread +
        Number(shouldIncrementDmUnread({ isOwn: false, isActive: false, wasPresent })),
    };
  };

  const receiveNotification = receive;
  const receiveSocketEvent = receive;
  const initial = { messages: [], unread: 0 };
  const notificationThenSocket = receiveSocketEvent(receiveNotification(initial));
  const socketThenNotification = receiveNotification(receiveSocketEvent(initial));
  for (const state of [notificationThenSocket, socketThenNotification]) {
    assert.equal(state.messages.length, 1);
    assert.equal(state.unread, 1);
  }
});
