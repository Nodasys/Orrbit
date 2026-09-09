/**
 * Integration coverage for DM optimistic concurrency (edit conflict).
 * Requires a disposable DATABASE_URL whose database name contains "test".
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { assertDestructiveTestDatabase } from "../../tests/destructive-test-database.js";
import { resolveOrCreateDirect } from "./conversation.service.js";
import { createDmMessage, updateDmMessage } from "./message.service.js";
import { acceptMessageRequest } from "./request.service.js";

assertDestructiveTestDatabase();

async function makeUser(label: string, suffix: string) {
  return prisma.user.create({
    data: {
      email: `occ-${label}-${suffix}@example.invalid`,
      username: `occ_${label}_${suffix}`,
      usernameNormalized: `occ_${label}_${suffix}`,
      passwordHash: "integration-test-only",
      preference: {
        create: {
          preferences: {
            privacy: {
              whoCanMessageRequest: "everyone",
              whoCanSendContactRequest: "everyone",
              whoCanFindByUsername: "everyone",
            },
          },
        },
      },
    },
  });
}

test("DM concurrent edits: first writer wins, stale version conflicts", async () => {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const alice = await makeUser("a", suffix);
  const bob = await makeUser("b", suffix);

  try {
    const direct = await resolveOrCreateDirect(alice.id, { userId: bob.id });
    const sent = await createDmMessage(alice.id, direct.id, {
      content: "original",
      clientMessageId: `temp-occ-${suffix}`,
    });
    assert.equal(sent.version, 1);

    const request = await prisma.dmMessageRequest.findFirst({
      where: { conversationId: direct.id, toUserId: bob.id, status: "PENDING" },
    });
    if (request) await acceptMessageRequest(bob.id, request.id);

    const first = await updateDmMessage(alice.id, sent.id, {
      content: "device-a edit",
      expectedVersion: 1,
    });
    assert.equal(first.content, "device-a edit");
    assert.equal(first.version, 2);
    assert.ok(first.editedAt);

    await assert.rejects(
      () =>
        updateDmMessage(alice.id, sent.id, {
          content: "device-b stale edit",
          expectedVersion: 1,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.statusCode, 409);
        assert.equal(error.code, "MESSAGE_EDIT_CONFLICT");
        assert.match(error.message, /another device/i);
        return true;
      },
    );

    const persisted = await prisma.dmMessage.findUniqueOrThrow({ where: { id: sent.id } });
    assert.equal(persisted.version, 2);

    const second = await updateDmMessage(alice.id, sent.id, {
      content: "device-b after reload",
      expectedVersion: 2,
    });
    assert.equal(second.content, "device-b after reload");
    assert.equal(second.version, 3);

    await prisma.dmConversation.delete({ where: { id: direct.id } });
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: [alice.id, bob.id] } } });
  }
});
