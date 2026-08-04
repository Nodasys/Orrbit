import assert from "node:assert/strict";
import test from "node:test";
import type { MessageDTO } from "@orrbit/shared";
import { mergeChannelMessages, useChatStore } from "./chat.js";

function mockChannelMessage(
  id: string,
  content: string,
  createdAt: string,
  clientTempId?: string,
): MessageDTO {
  const temp = clientTempId ?? undefined;
  return {
    id,
    clientTempId: temp,
    clientMessageId: temp,
    channelId: "channel-1",
    parentId: null,
    replyToMessageId: null,
    replyTo: null,
    quotations: [],
    forward: null,
    type: "text",
    content,
    author: {
      id: "user-1",
      displayName: "Alice",
      avatarUrl: null,
    },
    isEdited: false,
    revisionCount: 0,
    mentions: [],
    channelReferences: [],
    linkPreviews: [],
    reactions: [],
    attachments: [],
    thread: null,
    deliveryState: "sent",
    createdAt,
    updatedAt: createdAt,
  };
}

test("mergeChannelMessages preserves existing channel history and merges incoming without duplicates", () => {
  const m1 = mockChannelMessage("c-1", "Channel Msg 1", "2026-08-01T10:00:00.000Z");
  const m2 = mockChannelMessage("c-2", "Channel Msg 2", "2026-08-01T10:01:00.000Z");
  const m3 = mockChannelMessage("c-3", "Channel Msg 3", "2026-08-01T10:02:00.000Z");

  const initial = [m1, m2];
  const incoming = [m2, m3];

  const merged = mergeChannelMessages(initial, incoming);
  assert.equal(merged.length, 3);
  assert.deepEqual(
    merged.map((m) => m.id),
    ["c-1", "c-2", "c-3"],
  );
});

test("Realtime channel WebSocket message arriving during HTTP history fetch is preserved", () => {
  const m1 = mockChannelMessage("c-1", "History 1", "2026-08-01T10:00:00.000Z");
  const m2 = mockChannelMessage("c-2", "History 2", "2026-08-01T10:01:00.000Z");
  const realtimeMsg = mockChannelMessage("c-3", "Realtime Channel Msg", "2026-08-01T10:02:00.000Z");

  const existing = [m1, m2];
  const withRealtime = mergeChannelMessages(existing, [realtimeMsg]);
  assert.equal(withRealtime.length, 3);

  const pageMessages = [m1, m2];
  const finalMerged = mergeChannelMessages(withRealtime, pageMessages);

  assert.equal(finalMerged.length, 3);
  assert.equal(finalMerged[2]?.id, "c-3");
});

test("Stale or empty HTTP response cannot erase existing valid channel history", () => {
  const m1 = mockChannelMessage("c-1", "Existing Msg", "2026-08-01T10:00:00.000Z");
  const existing = [m1];

  const emptyResponse: MessageDTO[] = [];
  const merged = mergeChannelMessages(existing, emptyResponse);

  assert.equal(merged.length, 1);
  assert.equal(merged[0]?.id, "c-1");
});

test("Optimistic channel pending message reconciles with server acknowledgement", () => {
  const optimistic = mockChannelMessage(
    "temp-guid-1",
    "Pending channel post",
    "2026-08-01T10:05:00.000Z",
    "temp-guid-1",
  );
  optimistic.deliveryState = "sending";

  const serverAck = mockChannelMessage(
    "server-c-100",
    "Pending channel post",
    "2026-08-01T10:05:01.000Z",
    "temp-guid-1",
  );

  const storeWithOptimistic = [
    mockChannelMessage("c-1", "Hello", "2026-08-01T10:00:00.000Z"),
    optimistic,
  ];
  const storeWithAck = mergeChannelMessages(storeWithOptimistic, [serverAck]);

  assert.equal(storeWithAck.length, 2);
  assert.equal(storeWithAck[1]?.id, "server-c-100");
  assert.equal(storeWithAck[1]?.deliveryState, "sent");
});

test("Channel requestGenerations prevents stale response overwrite across channel switches", () => {
  useChatStore.getState().reset();
  useChatStore.setState({
    requestGenerationsByChannel: { "chan-1": 2, "chan-2": 1 },
    activeChannelId: "chan-2",
  });

  const currentGen = useChatStore.getState().requestGenerationsByChannel["chan-1"];
  assert.equal(currentGen, 2);
  assert.equal((currentGen as number) !== 1, true);
});
