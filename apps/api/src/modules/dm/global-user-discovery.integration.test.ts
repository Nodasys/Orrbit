import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { directParticipantKey } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { blockUser } from "./block.service.js";
import {
  acceptContactRequest,
  sendContactRequest,
} from "./contact.service.js";
import { resolveOrCreateDirect } from "./conversation.service.js";
import { searchUsers } from "./user-search.service.js";

const enabled = Boolean(process.env.DATABASE_URL);
const integrationTest = enabled ? test : test.skip;
const suffix = Date.now().toString(36);
const ids: string[] = [];
const pairKeys: string[] = [];

after(async () => {
  if (!enabled) return;
  if (pairKeys.length > 0) {
    await prisma.dmConversation.deleteMany({
      where: { participantKey: { in: pairKeys } },
    });
  }
  if (ids.length > 0) {
    await prisma.securityAuditLog.deleteMany({
      where: {
        OR: [
          { userId: { in: ids } },
          ...ids.map((id) => ({ metadata: { equals: { targetUserId: id } } })),
        ],
      },
    });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.$disconnect();
});

describe("global user discovery database flow", () => {
  integrationTest("works without a shared workspace and preserves all invariants", async () => {
    const [alice, bob, hidden, rejecting] = await Promise.all([
      prisma.user.create({
        data: {
          email: `global-alice-${suffix}@example.invalid`,
          username: `gd_a_${suffix}`,
          usernameNormalized: `gd_a_${suffix}`,
          displayName: "Global Alice",
          passwordHash: "integration-fixture",
          accountState: "active",
          emailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          email: `global-bob-${suffix}@example.invalid`,
          username: `gd_b_${suffix}`,
          usernameNormalized: `gd_b_${suffix}`,
          displayName: "Global Bob",
          passwordHash: "integration-fixture",
          accountState: "active",
          emailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          email: `global-hidden-${suffix}@example.invalid`,
          username: `gd_h_${suffix}`,
          usernameNormalized: `gd_h_${suffix}`,
          displayName: "Hidden User",
          passwordHash: "integration-fixture",
          accountState: "active",
          emailVerified: true,
          preference: {
            create: {
              preferences: {
                privacy: {
                  whoCanFindByUsername: "shared_workspace",
                  whoCanFindByDisplayName: "shared_workspace",
                },
              },
            },
          },
        },
      }),
      prisma.user.create({
        data: {
          email: `global-rejecting-${suffix}@example.invalid`,
          username: `gd_r_${suffix}`,
          usernameNormalized: `gd_r_${suffix}`,
          displayName: "Rejecting User",
          passwordHash: "integration-fixture",
          accountState: "active",
          emailVerified: true,
          preference: {
            create: {
              preferences: {
                privacy: {
                  whoCanFindByUsername: "everyone",
                  whoCanSendContactRequest: "nobody",
                },
              },
            },
          },
        },
      }),
    ]);
    ids.push(alice.id, bob.id, hidden.id, rejecting.id);
    pairKeys.push(
      directParticipantKey(alice.id, bob.id),
      directParticipantKey(alice.id, hidden.id),
      directParticipantKey(alice.id, rejecting.id),
    );

    const found = await searchUsers(alice.id, {
      q: bob.username.toUpperCase(),
      limit: 20,
    });
    assert.equal(found.users.length, 1);
    assert.equal(found.users[0]?.id, bob.id);
    assert.equal("email" in (found.users[0] ?? {}), false);
    assert.equal(found.users[0]?.mutualWorkspaceCount, 0);

    const first = await sendContactRequest(alice.id, bob.id);
    const repeated = await sendContactRequest(alice.id, bob.id);
    assert.equal(repeated.id, first.id);
    assert.equal(
      await prisma.contactRelationship.count({
        where: { pairKey: directParticipantKey(alice.id, bob.id) },
      }),
      1,
    );
    assert.equal(
      await prisma.notification.count({
        where: {
          userId: bob.id,
          actorUserId: alice.id,
          type: "DM_CONTACT_REQUEST",
        },
      }),
      1,
    );

    await acceptContactRequest(bob.id, first.id);
    assert.equal(
      await prisma.contactRelationship.count({
        where: {
          pairKey: directParticipantKey(alice.id, bob.id),
          status: "accepted",
        },
      }),
      1,
    );

    const direct = await resolveOrCreateDirect(alice.id, { userId: bob.id });
    const repeatedDirect = await resolveOrCreateDirect(bob.id, { userId: alice.id });
    assert.equal(repeatedDirect.id, direct.id);

    const hiddenResult = await searchUsers(alice.id, {
      q: hidden.username,
      limit: 20,
    });
    assert.equal(hiddenResult.users.length, 0);

    const rejectingResult = await searchUsers(alice.id, {
      q: rejecting.username,
      limit: 20,
    });
    assert.equal(rejectingResult.users[0]?.canSendContactRequest, false);
    await assert.rejects(
      sendContactRequest(alice.id, rejecting.id),
      (cause: unknown) =>
        cause instanceof Error &&
        "code" in cause &&
        cause.code === "CONTACT_REQUEST_NOT_ALLOWED",
    );

    await blockUser(bob.id, alice.id);
    await assert.rejects(
      sendContactRequest(alice.id, bob.id),
      (cause: unknown) =>
        cause instanceof Error &&
        "code" in cause &&
        cause.code === "USER_BLOCKED",
    );
    await assert.rejects(
      resolveOrCreateDirect(alice.id, { userId: bob.id }),
      /blocked/i,
    );
    const blockedSearch = await searchUsers(alice.id, {
      q: bob.username,
      limit: 20,
    });
    assert.equal(blockedSearch.users.length, 0);
  });
});
