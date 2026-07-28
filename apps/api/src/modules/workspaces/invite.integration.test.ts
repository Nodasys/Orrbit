import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { assertDestructiveTestDatabase } from "../../tests/destructive-test-database.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required");
assertDestructiveTestDatabase(testDatabaseUrl);
process.env.DATABASE_URL = testDatabaseUrl;

let prisma: typeof import("../../lib/prisma.js").prisma;
let invites: typeof import("./invite.service.js");
let ownerId = "";
let inviteeIds: string[] = [];
let workspaceId = "";

before(async () => {
  ({ prisma } = await import("../../lib/prisma.js"));
  invites = await import("./invite.service.js");
  const suffix = randomUUID().replaceAll("-", "");
  const users = await Promise.all(
    ["owner", "first", "second"].map((name) =>
      prisma.user.create({
        data: {
          email: `${name}-${suffix}@test.orrbit.local`,
          username: `${name}_${suffix.slice(0, 12)}`,
          usernameNormalized: `${name}_${suffix.slice(0, 12)}`,
          passwordHash: "not-used",
        },
      }),
    ),
  );
  ownerId = users[0]!.id;
  inviteeIds = users.slice(1).map((user) => user.id);
  const workspace = await prisma.workspace.create({
    data: {
      name: "Invite integration",
      slug: `invite-integration-${suffix}`,
      ownerId,
      members: { create: { userId: ownerId, role: "owner" } },
    },
  });
  workspaceId = workspace.id;
});

after(async () => {
  await prisma.workspace.deleteMany({ where: { id: workspaceId } });
  await prisma.user.deleteMany({ where: { id: { in: [ownerId, ...inviteeIds] } } });
  await prisma.$disconnect();
});

describe("secure workspace invitations", () => {
  it("stores encrypted tokens and atomically enforces max uses", async () => {
    const created = await invites.createInvite(ownerId, workspaceId, {
      expiresIn: "24h",
      maxUses: "1",
    });
    const stored = await prisma.workspaceInvite.findUniqueOrThrow({
      where: { id: created.id },
    });
    assert.equal(stored.code, invites.hashInviteToken(created.code));
    assert.notEqual(stored.code, created.code);
    assert.ok(stored.codeCiphertext);

    const attempts = await Promise.allSettled(
      inviteeIds.map((userId) => invites.acceptInvite(userId, created.code)),
    );
    assert.equal(attempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
    assert.equal(attempts.filter((attempt) => attempt.status === "rejected").length, 1);
    const consumed = await prisma.workspaceInvite.findUniqueOrThrow({
      where: { id: created.id },
    });
    assert.equal(consumed.usesCount, 1);

    await invites.revokeInvite(ownerId, workspaceId, created.id);
    const preview = await invites.getInvitePreview(created.code);
    assert.equal(preview.revoked, true);
  });
});
