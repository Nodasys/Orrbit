import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { emojiToUnified, isValidReactionEmoji, normalizeReactionEmoji } from "@orrbit/shared";
import { BadRequestError, ForbiddenError } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { listUserEmojiUsage, recordEmojiUsage } from "../modules/messages/emoji-usage.service.js";
import {
  createMessage,
  createThreadReply,
  deleteMessage,
  listMessages,
  listThreadReplies,
} from "../modules/messages/message.service.js";
import { toggleMessageReaction } from "../modules/messages/reaction.service.js";

const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;

let ownerId = "";
let memberId = "";
let outsiderId = "";
let workspaceId = "";
let channelId = "";

before(async () => {
  const [owner, member, outsider] = await Promise.all(
    [
      { displayName: "Owner", emailPrefix: "owner" },
      { displayName: "Member", emailPrefix: "member" },
      { displayName: "Outsider", emailPrefix: "outsider" },
    ].map(({ displayName, emailPrefix }) => {
      const username = `${emailPrefix}_${suffix}`.slice(0, 24).toLowerCase();
      return prisma.user.create({
        data: {
          email: `${emailPrefix}-${suffix}@test.orrbit.local`,
          displayName,
          username,
          usernameNormalized: username,
          emailVerified: true,
          emailVerifiedAt: new Date(),
          passwordHash: "integration-test-only",
        },
      });
    }),
  );
  ownerId = owner!.id;
  memberId = member!.id;
  outsiderId = outsider!.id;

  const workspace = await prisma.workspace.create({
    data: {
      name: `Thread tests ${suffix}`,
      slug: `thread-tests-${suffix}`,
      ownerId,
      members: {
        create: [
          { userId: ownerId, role: "owner" },
          { userId: memberId, role: "member" },
        ],
      },
    },
  });
  workspaceId = workspace.id;

  const channel = await prisma.channel.create({
    data: {
      workspaceId,
      name: `general-${suffix}`.slice(0, 80),
      type: "public",
      createdById: ownerId,
    },
  });
  channelId = channel.id;
});

after(async () => {
  await prisma.workspace.deleteMany({ where: { id: workspaceId } });
  await prisma.user.deleteMany({
    where: { id: { in: [ownerId, memberId, outsiderId] } },
  });
});

describe("emoji validation", () => {
  it("accepts standard unicode emoji", () => {
    const normalized = normalizeReactionEmoji("👍");
    assert.ok(normalized);
    assert.equal(normalized!.emoji, "👍");
    assert.equal(normalized!.emojiUnified, emojiToUnified("👍"));
  });

  it("rejects arbitrary HTML", () => {
    assert.equal(isValidReactionEmoji("<script>alert(1)</script>"), false);
    assert.equal(normalizeReactionEmoji("<b>👍</b>"), null);
  });

  it("rejects long text pretending to be emoji", () => {
    assert.equal(isValidReactionEmoji("this is not an emoji reaction"), false);
  });
});

describe("channel message idempotency", () => {
  it("returns the authoritative message for a repeated client identifier", async () => {
    const clientMessageId = `test-${crypto.randomUUID()}`;
    const first = await createMessage(ownerId, channelId, {
      content: "Idempotent channel message",
      clientMessageId,
    });
    const repeated = await createMessage(ownerId, channelId, {
      content: "This retry must not create a duplicate",
      clientMessageId,
    });
    assert.equal(repeated.id, first.id);
    assert.equal(repeated.clientMessageId, clientMessageId);
    assert.equal(repeated.content, "Idempotent channel message");
  });
});

describe("inline replies", () => {
  it("stores replyToMessageId and appears in main feed", async () => {
    const root = await createMessage(ownerId, channelId, { content: "Deployment finished." });
    const inline = await createMessage(memberId, channelId, {
      content: "Great, checking now.",
      replyToMessageId: root.id,
    });

    assert.equal(inline.replyToMessageId, root.id);
    assert.equal(inline.parentId, null);
    assert.ok(inline.replyTo);
    assert.equal(inline.replyTo?.id, root.id);

    const feed = await listMessages(memberId, channelId, { limit: 50 });
    assert.ok(feed.messages.some((message) => message.id === inline.id));
  });

  it("rejects inline reply to a thread reply", async () => {
    const root = await createMessage(ownerId, channelId, { content: "Root message" });
    const threadReply = await createThreadReply(memberId, channelId, root.id, {
      content: "Thread only",
    });

    await assert.rejects(
      () =>
        createMessage(ownerId, channelId, {
          content: "Should fail",
          replyToMessageId: threadReply.id,
        }),
      (err: unknown) => err instanceof BadRequestError,
    );
  });
});

describe("thread replies", () => {
  it("does not appear in main channel feed and increments count", async () => {
    const root = await createMessage(ownerId, channelId, { content: "Discuss here" });
    const reply = await createThreadReply(memberId, channelId, root.id, {
      content: "Thread reply one",
    });

    assert.equal(reply.parentId, root.id);
    assert.equal(reply.replyToMessageId, null);

    const feed = await listMessages(ownerId, channelId, { limit: 50 });
    assert.equal(
      feed.messages.some((message) => message.id === reply.id),
      false,
    );

    const rootInFeed = feed.messages.find((message) => message.id === root.id);
    assert.ok(rootInFeed?.thread);
    assert.equal(rootInFeed.thread?.replyCount, 1);

    const threadPage = await listThreadReplies(ownerId, root.id, { limit: 50 });
    assert.equal(threadPage.messages.length, 1);
    assert.equal(threadPage.messages[0]?.id, reply.id);
  });

  it("decrements thread count when a thread reply is deleted", async () => {
    const root = await createMessage(ownerId, channelId, { content: "Count test" });
    const reply = await createThreadReply(memberId, channelId, root.id, {
      content: "Temporary reply",
    });

    await deleteMessage(memberId, reply.id);

    const updatedRoot = await prisma.message.findUnique({
      where: { id: root.id },
      select: { threadReplyCount: true },
    });
    assert.equal(updatedRoot?.threadReplyCount, 0);
  });

  it("denies outsiders without channel access", async () => {
    const root = await createMessage(ownerId, channelId, { content: "Private thread" });
    await assert.rejects(
      () =>
        createThreadReply(outsiderId, channelId, root.id, {
          content: "Should fail",
        }),
      (err: unknown) => err instanceof ForbiddenError || err instanceof Error,
    );
  });

  it("keeps thread replies when root is soft-deleted", async () => {
    const root = await createMessage(ownerId, channelId, { content: "Will be deleted" });
    const reply = await createThreadReply(memberId, channelId, root.id, {
      content: "Still here",
    });

    await deleteMessage(ownerId, root.id);

    const threadPage = await listThreadReplies(memberId, root.id, { limit: 50 });
    assert.equal(
      threadPage.messages.some((message) => message.id === reply.id),
      true,
    );
  });
});

describe("message reactions", () => {
  it("adds, toggles off, and prevents duplicate same-user reactions", async () => {
    const message = await createMessage(ownerId, channelId, { content: "React to me" });

    const added = await toggleMessageReaction(memberId, message.id, "👍");
    assert.equal(added.reactions.length, 1);
    assert.equal(added.reactions[0]?.count, 1);
    assert.equal(added.reactions[0]?.reactedByCurrentUser, true);

    const removed = await toggleMessageReaction(memberId, message.id, "👍");
    assert.equal(removed.reactions.length, 0);

    await toggleMessageReaction(ownerId, message.id, "👍");
    const secondUser = await toggleMessageReaction(memberId, message.id, "👍");
    assert.equal(secondUser.reactions[0]?.count, 2);
    assert.equal(secondUser.reactions[0]?.reactedByCurrentUser, true);

    const toggledOff = await toggleMessageReaction(memberId, message.id, "👍");
    assert.equal(toggledOff.reactions[0]?.count, 1);
    assert.equal(toggledOff.reactions[0]?.reactedByCurrentUser, false);
  });

  it("rejects invalid reaction payload", async () => {
    const message = await createMessage(ownerId, channelId, { content: "No html" });
    await assert.rejects(
      () => toggleMessageReaction(memberId, message.id, "<img src=x onerror=alert(1)>"),
      (err: unknown) => err instanceof BadRequestError,
    );
  });

  it("denies reactions on inaccessible messages", async () => {
    const message = await createMessage(ownerId, channelId, { content: "Hidden" });
    await assert.rejects(
      () => toggleMessageReaction(outsiderId, message.id, "👍"),
      (err: unknown) => err instanceof ForbiddenError || err instanceof Error,
    );
  });

  it("stores canonical emoji unified representation", async () => {
    const message = await createMessage(ownerId, channelId, { content: "Canonical" });
    await toggleMessageReaction(memberId, message.id, "👍");

    const row = await prisma.messageReaction.findFirst({
      where: { messageId: message.id, userId: memberId },
    });
    assert.ok(row);
    assert.equal(row!.emojiUnified, emojiToUnified("👍"));
  });
});

describe("emoji usage", () => {
  it("persists recent usage with upsert", async () => {
    const unified = emojiToUnified("🎉");
    await recordEmojiUsage(memberId, "🎉", unified);
    await recordEmojiUsage(memberId, "🎉", unified);

    const usage = await listUserEmojiUsage(memberId);
    const row = usage.find((item) => item.emojiUnified === unified);
    assert.ok(row);
    assert.equal(row!.useCount, 2);
  });
});
