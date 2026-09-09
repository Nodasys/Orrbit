import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../../lib/prisma.js";
import { revokeSession } from "../settings/session.service.js";
import { resolveOrCreateDirect } from "./conversation.service.js";
import { upsertDraft } from "./draft.service.js";
import {
  createDmMessage,
  deleteDmMessageForEveryone,
  listDmMessages,
  updateDmMessage,
} from "./message.service.js";
import { toggleDmReaction } from "./reaction.service.js";
import { markDmRead } from "./read.service.js";
import { acceptMessageRequest } from "./request.service.js";
import { searchInConversation } from "./search.service.js";

test("existing direct-message workflows remain server-encrypted without E2EE side effects", async () => {
  const suffix = randomUUID().replaceAll("-", "");
  const alice = await prisma.user.create({
    data: {
      email: `legacy-dm-alice-${suffix}@example.invalid`,
      username: `legacy_dm_a_${suffix}`,
      usernameNormalized: `legacy_dm_a_${suffix}`,
      passwordHash: "integration-test-only",
    },
  });
  const bob = await prisma.user.create({
    data: {
      email: `legacy-dm-bob-${suffix}@example.invalid`,
      username: `legacy_dm_b_${suffix}`,
      usernameNormalized: `legacy_dm_b_${suffix}`,
      passwordHash: "integration-test-only",
    },
  });
  const workspace = await prisma.workspace.create({
    data: {
      name: "Legacy DM regression",
      slug: `legacy-dm-${suffix}`,
      ownerId: alice.id,
      members: {
        create: [
          { userId: alice.id, role: "owner" },
          { userId: bob.id, role: "member" },
        ],
      },
    },
  });

  try {
    const direct = await resolveOrCreateDirect(alice.id, { userId: bob.id });
    const reopened = await resolveOrCreateDirect(bob.id, { userId: alice.id });
    assert.equal(reopened.id, direct.id);
    assert.equal(direct.securityMode, "SERVER_ENCRYPTED");

    const input = {
      content: "offline-safe legacy message",
      clientMessageId: `client-${suffix}`,
      replyToMessageId: null,
    };
    const sent = await createDmMessage(alice.id, direct.id, input);
    const reconciled = await createDmMessage(alice.id, direct.id, input);
    assert.equal(reconciled.id, sent.id, "uncertain delivery must reconcile idempotently");
    const request = await prisma.dmMessageRequest.findFirstOrThrow({
      where: { conversationId: direct.id, toUserId: bob.id, status: "PENDING" },
    });
    await acceptMessageRequest(bob.id, request.id);

    const edited = await updateDmMessage(alice.id, sent.id, {
      content: "edited legacy message",
      expectedVersion: 1,
    });
    assert.equal(edited.content, "edited legacy message");
    assert.equal(edited.version, 2);
    assert.equal(await prisma.dmMessageRevision.count({ where: { messageId: sent.id } }), 1);

    const reply = await createDmMessage(bob.id, direct.id, {
      content: "legacy reply",
      clientMessageId: `reply-${suffix}`,
      replyToMessageId: sent.id,
    });
    assert.equal(reply.replyTo?.id, sent.id);

    const added = await toggleDmReaction(bob.id, sent.id, "👍");
    assert.equal(added.length, 1);
    const removed = await toggleDmReaction(bob.id, sent.id, "👍");
    assert.equal(removed.length, 0);

    await markDmRead(bob.id, direct.id, reply.id);
    const bobMember = await prisma.dmMember.findUniqueOrThrow({
      where: { conversationId_userId: { conversationId: direct.id, userId: bob.id } },
    });
    assert.equal(bobMember.lastReadMessageId, reply.id);

    await upsertDraft(alice.id, direct.id, "legacy server-readable draft", sent.id);
    const search = await searchInConversation(alice.id, direct.id, {
      q: "edited",
      limit: 20,
    });
    assert.deepEqual(
      search.hits.map((hit) => hit.messageId),
      [sent.id],
    );

    const page = await listDmMessages(alice.id, direct.id, { limit: 50 });
    assert.equal(
      page.messages.some((message) => message.id === sent.id),
      true,
    );
    assert.equal(
      page.messages.some((message) => message.id === reply.id),
      true,
    );

    const session = await prisma.userSession.create({
      data: { userId: bob.id, name: "Second legacy device" },
    });
    await revokeSession(bob.id, session.id);
    assert.notEqual(
      (await prisma.userSession.findUniqueOrThrow({ where: { id: session.id } })).revokedAt,
      null,
    );

    const notification = await prisma.notification.findFirst({
      where: { messageId: { in: [sent.id, reply.id] } },
      orderBy: { createdAt: "desc" },
    });
    assert(notification);
    assert.equal(notification.conversationSecurityMode, "SERVER_ENCRYPTED");

    await deleteDmMessageForEveryone(alice.id, sent.id);
    assert.equal(
      (await prisma.dmMessage.findUniqueOrThrow({ where: { id: sent.id } })).deletedForEveryone,
      true,
    );

    assert.equal(
      await prisma.dmConversation.count({
        where: { id: direct.id, securityMode: "SERVER_ENCRYPTED" },
      }),
      1,
    );
    assert.equal(await prisma.e2eeEnvelope.count({ where: { conversationId: direct.id } }), 0);
    assert.equal(
      await prisma.cryptographicDevice.count({
        where: { userId: { in: [alice.id, bob.id] } },
      }),
      0,
    );
  } finally {
    const conversations = await prisma.dmConversation.findMany({
      where: { members: { some: { userId: { in: [alice.id, bob.id] } } } },
      select: { id: true },
    });
    await prisma.dmConversation.deleteMany({
      where: { id: { in: conversations.map(({ id }) => id) } },
    });
    await prisma.workspace.delete({ where: { id: workspace.id } });
    await prisma.user.deleteMany({ where: { id: { in: [alice.id, bob.id] } } });
  }
});
