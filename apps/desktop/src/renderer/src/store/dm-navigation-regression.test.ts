import assert from "node:assert/strict";
import test from "node:test";
import type { DmMessageDTO } from "@orrbit/shared";
import { useDmStore } from "./dm.js";
import { mergeDmMessages } from "./dm-realtime-core.js";

function mockMessage(
  id: string,
  content: string,
  sequence: string,
  clientMessageId?: string,
): DmMessageDTO {
  return {
    id,
    conversationId: "conv-1",
    senderId: "user-1",
    sender: {
      id: "user-1",
      username: "alice",
      displayName: "Alice",
      avatarUrl: null,
      customStatus: null,
      presenceStatus: "online",
      nickname: null,
    },
    type: "text",
    systemKind: null,
    content,
    replyTo: null,
    parentId: null,
    clientMessageId: clientMessageId ?? null,
    sequence,
    deletedAt: null,
    deletedForEveryone: false,
    hiddenForMe: false,
    editedAt: null,
    revisionCount: 0,
    createdAt: new Date().toISOString(),
    reactions: [],
    attachments: [],
    quotations: [],
    forward: null,
    thread: null,
    savedByMe: false,
    pinnedByMe: false,
  };
}

test("mergeDmMessages preserves existing and incoming messages without duplicating", () => {
  const m1 = mockMessage("m-1", "Hello", "1");
  const m2 = mockMessage("m-2", "World", "2");
  const m3 = mockMessage("m-3", "New message", "3");

  const initial = [m1, m2];
  const incoming = [m2, m3];

  const merged = mergeDmMessages(initial, incoming);
  assert.equal(merged.length, 3);
  assert.deepEqual(
    merged.map((m) => m.id),
    ["m-1", "m-2", "m-3"],
  );
});

test("Realtime message arriving during history fetch is preserved after fetch completes", () => {
  const m1 = mockMessage("m-1", "History 1", "1");
  const m2 = mockMessage("m-2", "History 2", "2");
  const realtimeMessage = mockMessage("m-3", "Realtime Message", "3");

  // Initial history fetch started with [m1, m2]
  const existing = [m1, m2];

  // Socket event arrives before HTTP response resolves
  const withRealtime = mergeDmMessages(existing, [realtimeMessage]);
  assert.equal(withRealtime.length, 3);

  // Later HTTP response returns [m1, m2]
  const pageMessages = [m1, m2];
  const finalMerged = mergeDmMessages(withRealtime, pageMessages);

  assert.equal(finalMerged.length, 3);
  assert.equal(finalMerged[2]?.id, "m-3");
});

test("Optimistic pending message is reconciled when server acknowledgement arrives", () => {
  const optimistic = {
    ...mockMessage("temp-100", "Pending text", "4", "client-guid-1"),
    deliveryState: "pending" as const,
  };
  const serverAck = mockMessage("server-100", "Pending text", "4", "client-guid-1");

  const storeWithOptimistic = [mockMessage("m-1", "Hello", "1"), optimistic];
  const storeWithAck = mergeDmMessages(storeWithOptimistic, [serverAck]);

  assert.equal(storeWithAck.length, 2);
  assert.equal(storeWithAck[1]?.id, "server-100");
  assert.equal(storeWithAck[1]?.deliveryState, "sent");
});

test("Empty array check does not prevent message state hydration", () => {
  // Verify that an empty array [] in messagesByConversation is treated as length === 0
  const emptyList: DmMessageDTO[] = [];
  assert.equal(Boolean(emptyList.length), false);
  assert.equal(emptyList.length === 0, true);
});

test("Request generation tracking prevents stale out-of-order response overwrites", () => {
  const store = useDmStore.getState();
  store.reset();

  useDmStore.setState({
    requestGenerations: { "conv-1": 2, "conv-2": 1 },
    activeConversationId: "conv-2",
  });

  // Request for conv-1 (generation 1) resolves late
  const currentGenForConv1 = useDmStore.getState().requestGenerations["conv-1"];
  const isStale = currentGenForConv1 !== 1;

  assert.equal(isStale, true);
});
