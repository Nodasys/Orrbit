import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { BUILTIN_INSTANCE_ROLE_KEYS, INSTANCE_PERMISSIONS } from "@orrbit/shared";
import { ForbiddenError } from "../lib/errors.js";
import { hashPassword } from "../lib/password.js";
import { prisma } from "../lib/prisma.js";
import { checkUsernameAvailability } from "../modules/auth/username.service.js";
import * as installationService from "../modules/installation/installation.service.js";
import {
  createInstanceMember,
  listInstanceMembers,
} from "../modules/instance-admin/instance-member.service.js";
import {
  assignRolesToUser,
  getMyInstancePermissions,
} from "../modules/instance-admin/instance-role.service.js";
import { bootstrapInstanceAuthorization } from "../modules/instance-admin/instance-roles.seed.js";
import { assertDestructiveTestDatabase } from "./destructive-test-database.js";

assertDestructiveTestDatabase();

const password = "AuthTest123456!";
let ipCounter = 0;

function testSuffix() {
  return `${Date.now()}${Math.random().toString(16).slice(2)}`;
}

function testUsername(prefix: string, suffix: string): string {
  const safe = suffix
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase()
    .slice(0, 12);
  return `${prefix}${safe}`.slice(0, 20);
}

function metadata(suffix: string) {
  ipCounter += 1;
  const bucket = suffix.split("").reduce((sum, char) => sum + char.charCodeAt(0), 0) % 200;
  return {
    name: "test",
    ipAddress: `10.${bucket + 1}.${ipCounter % 250}.${ipCounter}`,
    userAgent: "test",
  };
}

async function resetInstallationRow(): Promise<void> {
  await prisma.installationSession.deleteMany({});
  await prisma.user.updateMany({
    where: { isInstanceOwner: true },
    data: { isInstanceOwner: false },
  });
  await prisma.installation.updateMany({
    data: {
      state: "not_started",
      completedSteps: [],
      selectedLanguage: null,
      administratorUserId: null,
      instanceConfig: undefined,
      storageConfig: undefined,
      networkConfig: undefined,
      startupConfig: undefined,
      backupConfig: undefined,
      validationProgress: undefined,
      failureStage: null,
      diagnosticReference: null,
      installedVersion: null,
      lockToken: null,
      lockExpiresAt: null,
      completedAt: null,
    },
  });
}

describe("instance authorization integration", { concurrency: 1 }, () => {
  before(async () => {
    await bootstrapInstanceAuthorization();
  });

  test("first account becomes owner with owner role", async () => {
    const suffix = testSuffix();
    await resetInstallationRow();
    await installationService.startInstallation();
    await installationService.saveLanguage({ language: "en" });
    const username = testUsername("owner", suffix);
    const email = `owner-${suffix}@test.orrbit.local`;
    const result = await installationService.createInitialAdministrator(
      {
        username,
        displayName: "Owner User",
        email,
        password,
        passwordConfirm: password,
      },
      metadata(suffix),
    );
    assert.equal(result.user.email, email);
    const ownerUser = await prisma.user.findUniqueOrThrow({ where: { id: result.user.id } });
    assert.equal(ownerUser.isInstanceOwner, true);
    const ownerRole = await prisma.instanceRole.findUnique({
      where: { builtInKey: BUILTIN_INSTANCE_ROLE_KEYS.OWNER },
    });
    assert.ok(ownerRole);
    const assignment = await prisma.instanceRoleAssignment.findUnique({
      where: { userId_roleId: { userId: result.user.id, roleId: ownerRole!.id } },
    });
    assert.ok(assignment);
    const permissions = await getMyInstancePermissions(result.user.id);
    assert.equal(permissions.isInstanceOwner, true);
    assert.ok(permissions.permissions.includes(INSTANCE_PERMISSIONS.TRANSFER_OWNERSHIP));
  });

  test("username availability rejects case and surrounding whitespace", async () => {
    const suffix = testSuffix();
    const normalized = testUsername("user", suffix);
    await prisma.user.create({
      data: {
        username: normalized,
        usernameNormalized: normalized,
        displayName: "Existing",
        email: `existing-${suffix}@test.orrbit.local`,
        passwordHash: await hashPassword(password),
        emailVerified: true,
        emailVerifiedAt: new Date(),
      },
    });
    const upper = await checkUsernameAvailability(` ${normalized.toUpperCase()} `);
    assert.equal(upper.available, false);
    assert.equal(upper.valid, false);
    assert.equal(upper.reason, "INVALID_USERNAME");
  });

  test("display names can duplicate without conflict", async () => {
    const suffix = testSuffix();
    await resetInstallationRow();
    await installationService.startInstallation();
    await installationService.saveLanguage({ language: "en" });
    const owner = await installationService.createInitialAdministrator(
      {
        username: testUsername("owner2", suffix),
        displayName: "Same Name",
        email: `owner2-${suffix}@test.orrbit.local`,
        password,
        passwordConfirm: password,
      },
      metadata(suffix),
    );
    const member = await createInstanceMember(owner.user.id, {
      username: testUsername("member", suffix),
      displayName: "Same Name",
      email: `member-${suffix}@test.orrbit.local`,
      password,
    });
    assert.equal(member.displayName, "Same Name");
  });

  test("administrator cannot assign owner role", async () => {
    const suffix = testSuffix();
    await resetInstallationRow();
    await installationService.startInstallation();
    await installationService.saveLanguage({ language: "en" });
    const owner = await installationService.createInitialAdministrator(
      {
        username: testUsername("owner3", suffix),
        displayName: "Owner",
        email: `owner3-${suffix}@test.orrbit.local`,
        password,
        passwordConfirm: password,
      },
      metadata(suffix),
    );
    const adminRole = await prisma.instanceRole.findUniqueOrThrow({
      where: { builtInKey: BUILTIN_INSTANCE_ROLE_KEYS.ADMINISTRATOR },
    });
    const memberRole = await prisma.instanceRole.findUniqueOrThrow({
      where: { builtInKey: BUILTIN_INSTANCE_ROLE_KEYS.MEMBER },
    });
    const adminUser = await createInstanceMember(owner.user.id, {
      username: testUsername("admin", suffix),
      displayName: "Admin",
      email: `admin-${suffix}@test.orrbit.local`,
      password,
      roleIds: [adminRole.id],
    });
    const target = await createInstanceMember(owner.user.id, {
      username: testUsername("target", suffix),
      displayName: "Target",
      email: `target-${suffix}@test.orrbit.local`,
      password,
      roleIds: [memberRole.id],
    });
    const ownerRole = await prisma.instanceRole.findUniqueOrThrow({
      where: { builtInKey: BUILTIN_INSTANCE_ROLE_KEYS.OWNER },
    });
    await assert.rejects(
      () => assignRolesToUser(adminUser.id, target.id, [ownerRole.id]),
      ForbiddenError,
    );
  });

  test("member listing requires view users permission", async () => {
    const suffix = testSuffix();
    await resetInstallationRow();
    await installationService.startInstallation();
    await installationService.saveLanguage({ language: "en" });
    const owner = await installationService.createInitialAdministrator(
      {
        username: testUsername("owner4", suffix),
        displayName: "Owner",
        email: `owner4-${suffix}@test.orrbit.local`,
        password,
        passwordConfirm: password,
      },
      metadata(suffix),
    );
    const members = await listInstanceMembers(owner.user.id);
    assert.ok(members.length >= 1);
    const memberRole = await prisma.instanceRole.findUniqueOrThrow({
      where: { builtInKey: BUILTIN_INSTANCE_ROLE_KEYS.MEMBER },
    });
    const plain = await createInstanceMember(owner.user.id, {
      username: testUsername("plain", suffix),
      displayName: "Plain",
      email: `plain-${suffix}@test.orrbit.local`,
      password,
      roleIds: [memberRole.id],
    });
    await assert.rejects(() => listInstanceMembers(plain.id), ForbiddenError);
  });
});
