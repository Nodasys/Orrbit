import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { prisma } from "../lib/prisma.js";
import { hashPassword } from "../lib/password.js";
import { hashRefreshToken } from "../lib/tokens.js";
import { login, refresh } from "../modules/auth/auth.service.js";
import {
  disableAccount,
  updateProfile,
} from "../modules/settings/account.service.js";
import {
  downloadExport,
  getExport,
  issueExportDownloadToken,
  processDataExportJob,
  requestExport,
} from "../modules/settings/export.service.js";
import {
  getPreferences,
  updateNotificationPreferences,
  updatePreferences,
} from "../modules/settings/preferences.service.js";
import { addMember } from "../modules/workspace-admin/member.service.js";
import {
  createRole,
  updateRole,
} from "../modules/workspace-admin/role.service.js";
import { notificationPreferencesSchema } from "@orrbit/shared";

const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const password = "SettingsTest123456!";
let ownerId = "";
let memberId = "";
let workspaceId = "";

before(async () => {
  const passwordHash = await hashPassword(password);
  const ownerUsername = `owner_${suffix}`.slice(0, 24).toLowerCase();
  const memberUsername = `member_${suffix}`.slice(0, 24).toLowerCase();
  const [owner, member] = await Promise.all([
    prisma.user.create({
      data: {
        email: `settings-owner-${suffix}@test.orrbit.local`,
        displayName: "Settings Owner",
        username: ownerUsername,
        usernameNormalized: ownerUsername,
        emailVerified: true,
        emailVerifiedAt: new Date(),
        passwordHash,
      },
    }),
    prisma.user.create({
      data: {
        email: `settings-member-${suffix}@test.orrbit.local`,
        displayName: "Settings Member",
        username: memberUsername,
        usernameNormalized: memberUsername,
        emailVerified: true,
        emailVerifiedAt: new Date(),
        passwordHash,
      },
    }),
  ]);
  ownerId = owner.id;
  memberId = member.id;
  const workspace = await prisma.workspace.create({
    data: {
      name: `Settings tests ${suffix}`,
      slug: `settings-tests-${suffix}`,
      ownerId,
      members: { create: { userId: ownerId, role: "owner" } },
    },
  });
  workspaceId = workspace.id;
});

after(async () => {
  if (workspaceId) {
    await prisma.workspace.delete({ where: { id: workspaceId } });
  }
  await prisma.auditEvent.deleteMany({
    where: { actorId: { in: [ownerId, memberId].filter(Boolean) } },
  });
  await prisma.user.deleteMany({
    where: { id: { in: [ownerId, memberId].filter(Boolean) } },
  });
  await prisma.$disconnect();
});

test("login rotation stays on one session and reuse revokes the token family", async () => {
  const owner = await prisma.user.findUniqueOrThrow({ where: { id: ownerId } });
  const result = await login(
    { identifier: owner.email, password },
    {
      name: "Integration browser",
      userAgent: "Orrbit settings integration test",
      platform: "test",
      ipAddress: "127.0.0.1",
    },
  );
  const first = await prisma.refreshToken.findUniqueOrThrow({
    where: { tokenHash: hashRefreshToken(result.tokens!.refreshToken) },
  });
  assert.ok(first.sessionId);
  assert.ok(result.tokens);

  const rotated = await refresh(result.tokens!.refreshToken);
  const second = await prisma.refreshToken.findUniqueOrThrow({
    where: { tokenHash: hashRefreshToken(rotated.refreshToken) },
  });
  assert.equal(second.sessionId, first.sessionId);
  assert.ok(
    (await prisma.refreshToken.findUniqueOrThrow({ where: { id: first.id } }))
      .revokedAt,
  );
  await assert.rejects(() => refresh(result.tokens!.refreshToken), /reuse detected/i);
  assert.ok(
    (
      await prisma.userSession.findUniqueOrThrow({
        where: { id: first.sessionId! },
      })
    ).revokedAt,
  );
  await assert.rejects(() => refresh(rotated.refreshToken), /reuse detected|revoked|expired/i);
});

test("profile and preference updates remain isolated per user", async () => {
  const profile = await updateProfile(ownerId, {
    username: `owner.${suffix}`.slice(0, 32),
    timeZone: "Europe/Paris",
  });
  assert.equal(profile.timeZone, "Europe/Paris");

  await updatePreferences(ownerId, {
    version: 1,
    preferences: { appearance: { theme: "dark" } },
  });
  assert.deepEqual((await getPreferences(memberId)).preferences, {});

  const notifications = await updateNotificationPreferences(
    ownerId,
    notificationPreferencesSchema.parse({
    desktop: true,
    browser: false,
    mentionsOnly: true,
    directMessages: true,
    groupMessages: true,
    workspace: true,
    calls: false,
    eventReminders: true,
    preview: true,
    durationSeconds: 5,
    doNotDisturb: null,
    workspaceOverrides: {},
      channelOverrides: {},
    }),
  );
  assert.equal(notifications.mentionsOnly, true);
});

test("custom role managers cannot grant permissions they do not hold", async () => {
  const managerRole = await createRole(ownerId, workspaceId, {
    name: "Member Manager",
    color: "#f97316",
    sortOrder: 5,
    permissions: { "members.manage": true, "roles.manage": true },
  });
  const member = await addMember(ownerId, workspaceId, {
    email: `settings-member-${suffix}@test.orrbit.local`,
    role: "member",
    customRoleId: managerRole.id,
  });
  assert.equal(member.customRoleId, managerRole.id);

  await assert.rejects(
    createRole(memberId, workspaceId, {
      name: "Escalated Observer",
      color: "#64748b",
      sortOrder: 10,
      permissions: { "audit.view": true },
    }),
    /audit\.view permission/,
  );
  const createdByMember = await createRole(memberId, workspaceId, {
    name: "Observer",
    color: "#64748b",
    sortOrder: 10,
    permissions: {},
  });
  const updated = await updateRole(memberId, workspaceId, createdByMember.id, {
    sortOrder: 12,
  });
  assert.equal(updated.sortOrder, 12);
});

test("exports are bounded and ownership-protected", async () => {
  const job = await requestExport(ownerId, {
    sections: ["account", "workspaces", "loginHistory"],
  });
  assert.equal(job.status, "pending");
  const lifecycleJob = await prisma.lifecycleJob.findFirstOrThrow({
    where: { type: "data_export", targetId: job.id },
  });
  await processDataExportJob(lifecycleJob);
  const { token } = await issueExportDownloadToken(ownerId, job.id);
  const payload = JSON.parse((await downloadExport(ownerId, job.id, token)).toString("utf8"));
  assert.equal(typeof payload, "object");
  await assert.rejects(
    () => downloadExport(memberId, job.id, token),
    /not found/i,
  );
  await prisma.dataExportJob.update({
    where: { id: job.id },
    data: { expiresAt: new Date(Date.now() - 1_000) },
  });
  assert.equal((await getExport(ownerId, job.id)).status, "expired");
  await assert.rejects(
    () => issueExportDownloadToken(ownerId, job.id),
    /not available/i,
  );
});

test("workspace owners cannot disable their account before transfer", async () => {
  await assert.rejects(
    () => disableAccount(ownerId, password),
    /transfer or delete owned workspaces/i,
  );
});
