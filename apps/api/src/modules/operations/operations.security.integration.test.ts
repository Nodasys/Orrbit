import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { hashPassword } from "../../lib/password.js";
import { login } from "../auth/auth.service.js";
import { bootstrapInstanceAuthorization } from "../instance-admin/instance-roles.seed.js";
import { assertDestructiveTestDatabase } from "../../tests/destructive-test-database.js";

assertDestructiveTestDatabase();

const suffix = `${Date.now()}${Math.random().toString(16).slice(2)}`;
const password = "OperationsTest123456!";
let app: FastifyInstance;
let ownerId = "";
let memberId = "";
let workspaceId = "";
let ownerToken = "";
let memberToken = "";
let previousOwnerId = "";

before(async () => {
  await bootstrapInstanceAuthorization();
  const previousOwner = await prisma.user.findFirst({
    where: { isInstanceOwner: true },
    select: { id: true },
  });
  if (previousOwner) {
    previousOwnerId = previousOwner.id;
    await prisma.user.update({
      where: { id: previousOwner.id },
      data: { isInstanceOwner: false },
    });
  }
  const passwordHash = await hashPassword(password);
  const [owner, member] = await Promise.all([
    prisma.user.create({
      data: {
        email: `ops-owner-${suffix}@test.orrbit.local`,
        username: `opsowner${suffix}`.slice(0, 24).toLowerCase(),
        usernameNormalized: `opsowner${suffix}`.slice(0, 24).toLowerCase(),
        displayName: "Operations Owner",
        passwordHash,
        emailVerified: true,
        accountState: "active",
        isInstanceOwner: true,
      },
    }),
    prisma.user.create({
      data: {
        email: `ops-member-${suffix}@test.orrbit.local`,
        username: `opsmember${suffix}`.slice(0, 24).toLowerCase(),
        usernameNormalized: `opsmember${suffix}`.slice(0, 24).toLowerCase(),
        displayName: "Workspace Administrator",
        passwordHash,
        emailVerified: true,
        accountState: "active",
      },
    }),
  ]);
  ownerId = owner.id;
  memberId = member.id;
  await bootstrapInstanceAuthorization();
  const workspace = await prisma.workspace.create({
    data: {
      name: `Operations security ${suffix}`,
      slug: `operations-security-${suffix}`,
      ownerId: member.id,
      members: { create: { userId: member.id, role: "owner" } },
    },
  });
  workspaceId = workspace.id;
  await prisma.installation.upsert({
    where: { id: "default" },
    create: { id: "default", state: "completed", completedAt: new Date() },
    update: { state: "completed", completedAt: new Date() },
  });
  ownerToken = (await login(
    { identifier: owner.email, password },
    { name: "test", ipAddress: "127.0.0.1" },
  )).tokens!.accessToken;
  memberToken = (await login(
    { identifier: member.email, password },
    { name: "test", ipAddress: "127.0.0.1" },
  )).tokens!.accessToken;
  app = await buildApp();
  await app.ready();
});

after(async () => {
  await app?.close();
  if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } });
  const createdIds = [ownerId, memberId].filter(Boolean);
  if (createdIds.length) {
    await prisma.securityAuditLog.deleteMany({ where: { userId: { in: createdIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdIds } } });
  }
  if (previousOwnerId) {
    await prisma.user.update({
      where: { id: previousOwnerId },
      data: { isInstanceOwner: true },
    });
  }
  await prisma.$disconnect();
});

test("operator dashboard requires instance authorization, not workspace ownership", async () => {
  const denied = await app.inject({
    method: "GET",
    url: "/api/operations/access",
    headers: { authorization: `Bearer ${memberToken}` },
  });
  assert.equal(denied.statusCode, 403);

  const allowed = await app.inject({
    method: "GET",
    url: "/api/operations/access",
    headers: { authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(allowed.statusCode, 200);
});

test("destructive operator actions require reauthentication", async () => {
  const missing = await app.inject({
    method: "POST",
    url: "/api/operations/backups",
    headers: { authorization: `Bearer ${ownerToken}` },
    payload: {},
  });
  assert.equal(missing.statusCode, 400);

  const wrong = await app.inject({
    method: "POST",
    url: "/api/operations/backups",
    headers: { authorization: `Bearer ${ownerToken}` },
    payload: { password: "wrong", kind: "manual", protected: true },
  });
  assert.equal(wrong.statusCode, 401);
});

test("media cleanup preview is operator-only and cleanup requires reauthentication", async () => {
  const denied = await app.inject({
    method: "GET",
    url: "/api/operations/media/cleanup-preview",
    headers: { authorization: `Bearer ${memberToken}` },
  });
  assert.equal(denied.statusCode, 403);

  const preview = await app.inject({
    method: "GET",
    url: "/api/operations/media/cleanup-preview",
    headers: { authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(preview.statusCode, 200);
  assert.equal(preview.json().dryRun, true);

  const cleanup = await app.inject({
    method: "POST",
    url: "/api/operations/media/cleanup",
    headers: { authorization: `Bearer ${ownerToken}` },
    payload: {},
  });
  assert.equal(cleanup.statusCode, 400);
});

test("no arbitrary shell or SQL operator routes exist and metrics require a separate token", async () => {
  for (const route of ["/api/operations/shell", "/api/operations/sql", "/api/operations/command"]) {
    const response = await app.inject({
      method: "POST",
      url: route,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { command: "whoami" },
    });
    assert.equal(response.statusCode, 404);
  }
  assert.equal((await app.inject({ method: "GET", url: "/api/metrics" })).statusCode, 401);
});
