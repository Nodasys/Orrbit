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
let app: Awaited<ReturnType<typeof import("../../app.js").buildApp>>;
let signAccessToken: typeof import("../../lib/tokens.js").signAccessToken;
let ownerId = "";
let ownerEmail = "";
let inviteeIds: string[] = [];
let customRoleMemberId = "";
let ordinaryMemberId = "";
let ordinaryMemberEmail = "";
let workspaceId = "";

before(async () => {
  ({ prisma } = await import("../../lib/prisma.js"));
  invites = await import("./invite.service.js");
  ({ signAccessToken } = await import("../../lib/tokens.js"));
  await prisma.installation.upsert({
    where: { id: "default" },
    create: { id: "default", state: "completed", completedAt: new Date() },
    update: { state: "completed", completedAt: new Date() },
  });
  app = await (await import("../../app.js")).buildApp();
  const suffix = randomUUID().replaceAll("-", "");
  const users = await Promise.all(
    ["owner", "first", "second", "custom", "member"].map((name) =>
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
  ownerEmail = users[0]!.email;
  inviteeIds = users.slice(1, 3).map((user) => user.id);
  customRoleMemberId = users[3]!.id;
  ordinaryMemberId = users[4]!.id;
  ordinaryMemberEmail = users[4]!.email;
  const workspace = await prisma.workspace.create({
    data: {
      name: "Invite integration",
      slug: `invite-integration-${suffix}`,
      ownerId,
      members: { create: { userId: ownerId, role: "owner" } },
    },
  });
  workspaceId = workspace.id;
  const customRole = await prisma.workspaceRoleDefinition.create({
    data: {
      workspaceId,
      name: "Invite manager",
      permissions: { "create.invites": true, "manage.invites": true },
    },
  });
  await prisma.workspaceMember.createMany({
    data: [
      {
        workspaceId,
        userId: customRoleMemberId,
        role: "member",
        customRoleId: customRole.id,
      },
      { workspaceId, userId: ordinaryMemberId, role: "member" },
    ],
  });
});

after(async () => {
  await app.close();
  await prisma.workspace.deleteMany({ where: { id: workspaceId } });
  await prisma.user.deleteMany({
    where: { id: { in: [ownerId, ...inviteeIds, customRoleMemberId, ordinaryMemberId] } },
  });
  await prisma.$disconnect();
});

describe("secure workspace invitations", () => {
  it("allows an owner and an authorized custom role, but rejects an ordinary member", async () => {
    const ownerInvite = await invites.createInvite(ownerId, workspaceId, {
      expiresIn: "24h",
      maxUses: "unlimited",
    });
    assert.equal(ownerInvite.maxUses, null);

    const customInvite = await invites.createInvite(customRoleMemberId, workspaceId, {
      expiresIn: "24h",
      maxUses: "unlimited",
    });
    assert.equal(customInvite.createdBy.id, customRoleMemberId);
    assert.ok(
      (await invites.listInvites(customRoleMemberId, workspaceId)).some(
        (invite) => invite.id === customInvite.id,
      ),
    );
    await assert.rejects(
      () =>
        invites.createInvite(ordinaryMemberId, workspaceId, {
          expiresIn: "24h",
          maxUses: "unlimited",
        }),
      (error: { statusCode?: number }) => error.statusCode === 403,
    );
  });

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
    const exhaustedPreview = await invites.getInvitePreview(created.code);
    assert.equal(exhaustedPreview.maxUsesReached, true);

    await invites.revokeInvite(ownerId, workspaceId, created.id);
    const preview = await invites.getInvitePreview(created.code);
    assert.equal(preview.revoked, true);
  });

  it("does not consume an invitation for an existing member", async () => {
    const created = await invites.createInvite(ownerId, workspaceId, {
      expiresIn: "24h",
      maxUses: "1",
    });
    const result = await invites.acceptInvite(ownerId, created.code);
    assert.equal(result.alreadyMember, true);
    const stored = await prisma.workspaceInvite.findUniqueOrThrow({
      where: { id: created.id },
    });
    assert.equal(stored.usesCount, 0);
  });

  it("rejects expired invitations and exposes only validity flags", async () => {
    const created = await invites.createInvite(ownerId, workspaceId, {
      expiresIn: "1h",
      maxUses: "unlimited",
    });
    await prisma.workspaceInvite.update({
      where: { id: created.id },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    const preview = await invites.getInvitePreview(created.code);
    assert.equal(preview.expired, true);
    assert.equal(preview.revoked, false);
    await assert.rejects(() => invites.acceptInvite(inviteeIds[0]!, created.code));
  });

  it("lists only active invitations", async () => {
    const active = await invites.createInvite(ownerId, workspaceId, {
      expiresIn: "24h",
      maxUses: "unlimited",
    });
    const expired = await invites.createInvite(ownerId, workspaceId, {
      expiresIn: "1h",
      maxUses: "unlimited",
    });
    const exhausted = await invites.createInvite(ownerId, workspaceId, {
      expiresIn: "24h",
      maxUses: "1",
    });
    const revoked = await invites.createInvite(ownerId, workspaceId, {
      expiresIn: "24h",
      maxUses: "unlimited",
    });
    await prisma.workspaceInvite.update({
      where: { id: expired.id },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    await prisma.workspaceInvite.update({
      where: { id: exhausted.id },
      data: { usesCount: 1 },
    });
    await invites.revokeInvite(ownerId, workspaceId, revoked.id);

    const listed = await invites.listInvites(ownerId, workspaceId);
    assert.ok(listed.some((invite) => invite.id === active.id));
    assert.ok(!listed.some((invite) => [expired.id, exhausted.id, revoked.id].includes(invite.id)));
  });

  it("returns controlled request errors and remains healthy", async () => {
    const ownerToken = signAccessToken({ sub: ownerId, email: ownerEmail });
    const memberToken = signAccessToken({
      sub: ordinaryMemberId,
      email: ordinaryMemberEmail,
    });
    const authorized = await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/invites`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { expiresIn: "24h", maxUses: "unlimited" },
    });
    assert.equal(authorized.statusCode, 201, authorized.body);
    assert.equal(authorized.json().invite.maxUses, null);

    for (const payload of [
      { expiresIn: "yesterday", maxUses: "unlimited" },
      { expiresIn: "24h", maxUses: -1 },
    ]) {
      const response = await app.inject({
        method: "POST",
        url: `/api/workspaces/${workspaceId}/invites`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload,
      });
      assert.equal(response.statusCode, 400);
    }

    const forbidden = await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/invites`,
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { expiresIn: "24h", maxUses: "unlimited" },
    });
    assert.equal(forbidden.statusCode, 403);

    const corrupt = await prisma.workspaceInvite.create({
      data: {
        workspaceId,
        createdById: ownerId,
        code: invites.hashInviteToken("corrupt-invite-code"),
        codeCiphertext: "invalid",
        codeIv: "invalid",
        codeAuthTag: "invalid",
        codeKeyVersion: 1,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const controlledFailure = await app.inject({
      method: "GET",
      url: `/api/workspaces/${workspaceId}/invites`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(controlledFailure.statusCode, 500);
    assert.equal(controlledFailure.json().error.code, "INTERNAL_ERROR");
    await prisma.workspaceInvite.delete({ where: { id: corrupt.id } });
    assert.equal((await app.inject({ method: "GET", url: "/health" })).statusCode, 200);
  });

  it("isolates a failed secondary side effect without terminating the API", async () => {
    const originalError = console.error;
    let logged = false;
    console.error = () => {
      logged = true;
    };
    try {
      await invites.runNoncriticalInviteSideEffect("test notification", async () => {
        throw new Error("secondary failure");
      });
    } finally {
      console.error = originalError;
    }
    assert.equal(logged, true);
    assert.equal((await app.inject({ method: "GET", url: "/health" })).statusCode, 200);
  });

  it("serves a no-store first-party HTTPS invitation handoff", async () => {
    const created = await invites.createInvite(ownerId, workspaceId, {
      expiresIn: "1h",
      maxUses: "unlimited",
    });
    const response = await app.inject({
      method: "GET",
      url: `/invite/${created.code}`,
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.headers["cache-control"], "no-store");
    assert.equal(response.headers["referrer-policy"], "no-referrer");
    assert.match(response.headers["content-security-policy"] ?? "", /default-src 'none'/);
    assert.match(response.body, /orrbit:\/\/invite\//);
    assert.doesNotMatch(response.body, /file:\/\/|<script|https?:\/\/[^"]+analytics/i);
  });
});
