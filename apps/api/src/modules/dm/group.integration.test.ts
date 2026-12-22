import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { directParticipantKey } from "@orrbit/shared";
import { ForbiddenError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { assertDestructiveTestDatabase } from "../../tests/destructive-test-database.js";
import { createGroupConversation, getConversation } from "./conversation.service.js";
import {
  addGroupMember,
  leaveGroup,
  removeGroupMember,
  transferOwnership,
  updateGroup,
} from "./group.service.js";
import { listDmMessages } from "./message.service.js";

assertDestructiveTestDatabase();

async function makeUser(label: string, suffix: string, privacy: Record<string, unknown> = {}) {
  return prisma.user.create({
    data: {
      email: `group-${label}-${suffix}@example.invalid`,
      username: `g_${label}_${suffix}`,
      usernameNormalized: `g_${label}_${suffix}`,
      displayName: label,
      passwordHash: "integration-test-only",
      preference: {
        create: {
          preferences: {
            privacy: {
              whoCanMessageRequest: "everyone",
              whoCanSendContactRequest: "everyone",
              whoCanFindByUsername: "everyone",
              ...privacy,
            },
          },
        },
      },
    },
  });
}

test("group create, rename, members, cutoff, transfer, and leave", async () => {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const [owner, member, late] = await Promise.all([
    makeUser("owner", suffix),
    makeUser("member", suffix),
    makeUser("late", suffix),
  ]);

  try {
    const created = await createGroupConversation(owner.id, {
      memberIds: [member.id],
      name: "Crew",
    });
    assert.equal(created.type, "GROUP");
    assert.equal(created.name, "Crew");
    assert.equal(created.ownerId, owner.id);
    assert.equal(created.memberCount, 2);
    assert.ok(Array.isArray(created.memberPreviews));

    const renamed = await updateGroup(owner.id, created.id, { name: "Paris" });
    assert.equal(renamed.name, "Paris");

    await assert.rejects(
      () => updateGroup(member.id, created.id, { name: "Nope" }),
      (error: unknown) => error instanceof ForbiddenError,
    );

    await assert.rejects(
      () => addGroupMember(member.id, created.id, late.id),
      (error: unknown) => error instanceof ForbiddenError,
    );

    await assert.rejects(
      () => leaveGroup(owner.id, created.id),
      (error: unknown) => error instanceof ForbiddenError,
    );

    const beforeAdd = await listDmMessages(owner.id, created.id, { limit: 50 });
    assert.ok(beforeAdd.messages.some((m) => m.systemKind === "group_renamed"));

    const withLate = await addGroupMember(owner.id, created.id, late.id);
    assert.equal(withLate.memberCount, 3);
    assert.equal(withLate.id, created.id);
    const lateView = await getConversation(late.id, created.id);
    assert.equal(lateView.memberCount, 3);

    const lateHistory = await listDmMessages(late.id, created.id, { limit: 50 });
    assert.equal(
      lateHistory.messages.some((m) => m.systemKind === "group_renamed"),
      false,
      "FROM_JOIN must hide pre-join history from new members",
    );

    await removeGroupMember(owner.id, created.id, late.id);
    await assert.rejects(() => getConversation(late.id, created.id));

    const transferred = await transferOwnership(owner.id, created.id, member.id);
    assert.equal(transferred.ownerId, member.id);

    await leaveGroup(owner.id, created.id);
    await assert.rejects(() => getConversation(owner.id, created.id));

    const remaining = await getConversation(member.id, created.id);
    assert.equal(remaining.ownerId, member.id);
    assert.equal(remaining.memberCount, 1);
  } finally {
    await prisma.dmConversation.deleteMany({
      where: { members: { some: { userId: { in: [owner.id, member.id, late.id] } } } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [owner.id, member.id, late.id] } },
    });
  }
});

test("group create rejects empty member list and self-only groups", async () => {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const owner = await makeUser("solo", suffix);
  try {
    await assert.rejects(() => createGroupConversation(owner.id, { memberIds: [] }));
    await assert.rejects(() => createGroupConversation(owner.id, { memberIds: [owner.id] }));
  } finally {
    await prisma.user.deleteMany({ where: { id: owner.id } });
  }
});

test("people choose who may add them to groups", async () => {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const [owner, open, closed, contactsOnly, friend] = await Promise.all([
    makeUser("gpowner", suffix),
    makeUser("gpopen", suffix),
    makeUser("gpclosed", suffix, { whoCanAddToGroups: "nobody" }),
    makeUser("gpcontacts", suffix, { whoCanAddToGroups: "contacts" }),
    makeUser("gpfriend", suffix, { whoCanAddToGroups: "contacts" }),
  ]);
  const users = [owner, open, closed, contactsOnly, friend];

  try {
    await prisma.contactRelationship.create({
      data: {
        pairKey: directParticipantKey(owner.id, friend.id),
        ownerId: owner.id,
        peerId: friend.id,
        status: "accepted",
        acceptedAt: new Date(),
      },
    });

    const isForbidden = (error: unknown) => error instanceof ForbiddenError;
    await assert.rejects(
      () => createGroupConversation(owner.id, { memberIds: [open.id, closed.id] }),
      isForbidden,
    );
    await assert.rejects(
      () => createGroupConversation(owner.id, { memberIds: [contactsOnly.id] }),
      isForbidden,
    );

    const group = await createGroupConversation(owner.id, { memberIds: [open.id, friend.id] });
    assert.equal(group.memberCount, 3);
    await assert.rejects(() => addGroupMember(owner.id, group.id, closed.id), isForbidden);
  } finally {
    const ids = users.map((user) => user.id);
    await prisma.dmConversation.deleteMany({
      where: { members: { some: { userId: { in: ids } } } },
    });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }
});
