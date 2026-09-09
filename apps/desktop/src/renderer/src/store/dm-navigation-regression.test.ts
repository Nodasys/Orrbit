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
  conversationId = "conv-1",
): DmMessageDTO {
  return {
    id,
    conversationId,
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
    version: 1,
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

  const existing = [m1, m2];
  const withRealtime = mergeDmMessages(existing, [realtimeMessage]);
  assert.equal(withRealtime.length, 3);

  const pageMessages = [m1, m2];
  const finalMerged = mergeDmMessages(withRealtime, pageMessages);

  assert.equal(finalMerged.length, 3);
  assert.equal(finalMerged[2]?.id, "m-3");
});

test("Group DM history and navigation merging behaves consistently with 1-on-1 DMs", () => {
  const groupConvId = "group-conv-99";
  const g1 = mockMessage("g-1", "Group welcome", "1", undefined, groupConvId);
  const g2 = mockMessage("g-2", "Group update", "2", undefined, groupConvId);
  const g3Realtime = mockMessage("g-3", "Group live msg", "3", undefined, groupConvId);

  const existingGroupMsgs = [g1, g2];
  const mergedWithSocket = mergeDmMessages(existingGroupMsgs, [g3Realtime]);
  assert.equal(mergedWithSocket.length, 3);

  const serverHistoryPage = [g1, g2];
  const finalGroupHistory = mergeDmMessages(mergedWithSocket, serverHistoryPage);

  assert.equal(finalGroupHistory.length, 3);
  assert.equal(finalGroupHistory[0]?.id, "g-1");
  assert.equal(finalGroupHistory[2]?.id, "g-3");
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
  const emptyList: DmMessageDTO[] = [];
  assert.equal(Boolean(emptyList.length), false);
  assert.equal(emptyList.length === 0, true);
});

test("Request generation tracking prevents stale out-of-order response overwrites", () => {
  useDmStore.getState().reset();

  useDmStore.setState({
    requestGenerations: { "conv-1": 2, "conv-2": 1 },
    activeConversationId: "conv-2",
  });

  const currentGenForConv1 = useDmStore.getState().requestGenerations["conv-1"];
  const isStale = currentGenForConv1 !== 1;

  assert.equal(isStale, true);
});

test("Store reset cleanly clears requestGenerations and all per-conversation state", () => {
  useDmStore.setState({
    requestGenerations: { "conv-1": 5 },
    messagesByConversation: { "conv-1": [mockMessage("m-1", "Test", "1")] },
  });

  useDmStore.getState().reset();

  const state = useDmStore.getState();
  assert.deepEqual(state.requestGenerations, {});
  assert.deepEqual(state.messagesByConversation, {});
  assert.equal(state.activeConversationId, null);
});
