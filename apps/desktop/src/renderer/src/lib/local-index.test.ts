import assert from "node:assert/strict";
import test from "node:test";
import type { DmMessageDTO, MessageDTO } from "@orrbit/shared";
import { channelMessageToIndex, dmMessageToIndex, snippetParts } from "./local-index.js";

const channelMessage = {
  id: "m1",
  channelId: "c1",
  parentId: null,
  type: "text",
  content: "Le planning est prêt",
  author: { id: "u1", displayName: "Alex", avatarUrl: null },
  attachments: [{ originalFilename: "planning.pdf" }],
  createdAt: "2026-12-27T10:00:00.000Z",
} as unknown as MessageDTO;

test("channel messages are indexed with their attachments' names", () => {
  const item = channelMessageToIndex(channelMessage, "w1");
  assert.equal(item?.body, "Le planning est prêt\nplanning.pdf");
  assert.equal(item?.scope, "channel");
  assert.equal(item?.workspaceId, "w1");
  assert.equal(item?.createdAt, Date.parse("2026-12-27T10:00:00.000Z"));
  assert.equal(channelMessageToIndex({ ...channelMessage, parentId: "p" }, "w1")?.scope, "thread");
});

test("temporary, system, unsent and empty messages are never indexed", () => {
  const temporary = { ...channelMessage, temporary: { kind: "timer" } } as unknown as MessageDTO;
  assert.equal(channelMessageToIndex(temporary, "w1"), null);
  assert.equal(channelMessageToIndex({ ...channelMessage, type: "system" }, "w1"), null);
  assert.equal(channelMessageToIndex({ ...channelMessage, deliveryState: "sending" }, "w1"), null);
  assert.equal(
    channelMessageToIndex({ ...channelMessage, content: " ", attachments: [] }, "w1"),
    null,
  );
});

test("direct messages are indexed until deleted", () => {
  const dm = {
    id: "d1",
    conversationId: "conv1",
    senderId: "u2",
    sender: { id: "u2", username: "maya", displayName: null },
    type: "text",
    content: "À demain",
    attachments: [],
    deletedAt: null,
    createdAt: "2026-12-27T11:00:00.000Z",
  } as unknown as DmMessageDTO;
  assert.equal(dmMessageToIndex(dm)?.authorName, "maya");
  assert.equal(dmMessageToIndex(dm)?.scope, "dm");
  assert.equal(dmMessageToIndex({ ...dm, deletedAt: "2026-12-27T12:00:00.000Z" }), null);
});

test("snippets split into plain and highlighted parts", () => {
  assert.deepEqual(snippetParts("Le \u0002déploiement\u0003 est \u0002prêt\u0003"), [
    { text: "Le ", match: false },
    { text: "déploiement", match: true },
    { text: " est ", match: false },
    { text: "prêt", match: true },
  ]);
  assert.deepEqual(snippetParts(""), []);
});
