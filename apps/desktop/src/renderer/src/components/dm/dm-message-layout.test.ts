import assert from "node:assert/strict";
import test from "node:test";
import type { DmMessageDTO } from "@orrbit/shared";
import { isSameMessageDate, shouldGroupDmMessage } from "./dm-message-layout.js";

const message = (id: string, createdAt: string): DmMessageDTO =>
  ({
    id,
    conversationId: "conversation",
    senderId: "sender",
    sender: null,
    type: "text",
    systemKind: null,
    content: id,
    replyTo: null,
    parentId: null,
    quotations: [],
    thread: null,
    forward: null,
    reactions: [],
    attachments: [],
    editedAt: null,
    revisionCount: 0,
    version: 1,
    deletedAt: null,
    deletedForEveryone: false,
    hiddenForMe: false,
    clientMessageId: null,
    sequence: id,
    createdAt,
  }) satisfies DmMessageDTO;

test("DM layout groups nearby same-sender messages without crossing dates", () => {
  const first = message("1", "2026-07-31T10:00:00.000Z");
  const nearby = message("2", "2026-07-31T10:02:00.000Z");
  const late = message("3", "2026-07-31T10:06:00.000Z");
  assert.equal(shouldGroupDmMessage(first, nearby), true);
  assert.equal(shouldGroupDmMessage(first, late), false);
  assert.equal(isSameMessageDate("2026-07-31T23:59:00", "2026-08-01T00:01:00"), false);
});

test("reply context starts a new DM message group", () => {
  const first = message("1", "2026-07-31T10:00:00.000Z");
  const reply = {
    ...message("2", "2026-07-31T10:01:00.000Z"),
    replyTo: {
      id: "1",
      senderId: "sender",
      senderName: "A",
      content: "x",
      unavailable: false,
    },
  };
  assert.equal(shouldGroupDmMessage(first, reply), false);
});
