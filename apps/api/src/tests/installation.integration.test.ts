import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { Prisma } from "@prisma/client";
import { hashPassword } from "../lib/password.js";
import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";
import { login } from "../modules/auth/auth.service.js";
import * as usernameService from "../modules/auth/username.service.js";
import * as installationService from "../modules/installation/installation.service.js";
import { assertDestructiveTestDatabase } from "./destructive-test-database.js";

assertDestructiveTestDatabase();

const suffix = `${Date.now()}${Math.random().toString(16).slice(2)}`;
const adminPassword = "InstallTest123456!";
let ipCounter = 0;

function testUsername(prefix: string, token: string): string {
  const safe = `${token}${suffix}`
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase()
    .slice(0, 14);
  return `${prefix}${safe}`.slice(0, 20);
}

function testMetadata() {
  ipCounter += 1;
  return { name: "test", ipAddress: `127.0.${ipCounter}`, userAgent: "test" };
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
      instanceConfig: Prisma.DbNull,
      storageConfig: Prisma.DbNull,
      networkConfig: Prisma.DbNull,
      startupConfig: Prisma.DbNull,
      backupConfig: Prisma.DbNull,
      validationProgress: Prisma.DbNull,
      failureStage: null,
      diagnosticReference: null,
      installedVersion: null,
      lockToken: null,
      lockExpiresAt: null,
      completedAt: null,
    },
  });
}

async function createAdminAtWizardStep(email: string, username: string) {
  const metadata = testMetadata();
  await installationService.startInstallation();
  await installationService.saveLanguage({ language: "en" });
  return installationService.createInitialAdministrator(
    {
      displayName: "Install Admin",
      username,
      email,
      password: adminPassword,
      passwordConfirm: adminPassword,
    },
    metadata,
  );
}

async function clearInstallationRateLimits(): Promise<void> {
  const keys = await redis.keys("rate:installation-admin:*");
  if (keys.length > 0) await redis.del(...keys);
}

describe("installation wizard", { concurrency: 1 }, () => {
  before(async () => {
    await clearInstallationRateLimits();
    await resetInstallationRow();
  });

  after(async () => {
    await resetInstallationRow();
    await prisma.$disconnect();
  });

  test("fresh installation is not configured", async () => {
    const status = await installationService.getInstallationStatus();
    assert.equal(status.configured, false);
    assert.equal(status.state, "not_started");
  });

  test("start installation advances to language step", async () => {
    await resetInstallationRow();
    const status = await installationService.startInstallation();
    assert.equal(status.state, "language_selection");
    assert.equal(status.currentStep, "language");
  });

  test("language selection is persisted", async () => {
    await resetInstallationRow();
    await installationService.startInstallation();
    const status = await installationService.saveLanguage({ language: "fr" });
    assert.equal(status.state, "administrator_creation");
    assert.ok(status.completedSteps.includes("language"));
  });

  test("invalid administrator email is rejected", async () => {
    await resetInstallationRow();
    await installationService.startInstallation();
    await installationService.saveLanguage({ language: "en" });
    await assert.rejects(
      () =>
        installationService.createInitialAdministrator(
          {
            displayName: "Admin",
            username: "admin_invalid",
            email: "not-an-email",
            password: adminPassword,
            passwordConfirm: adminPassword,
          },
          { name: "test", ipAddress: testMetadata().ipAddress, userAgent: "test" },
        ),
      /email/i,
    );
  });

  test("weak password is rejected", async () => {
    await resetInstallationRow();
    await installationService.startInstallation();
    await installationService.saveLanguage({ language: "en" });
    await assert.rejects(
      () =>
        installationService.createInitialAdministrator(
          {
            displayName: "Admin",
            username: testUsername("weak", "a"),
            email: `weak-${suffix}@test.orrbit.local`,
            password: "short",
            passwordConfirm: "short",
          },
          { name: "test", ipAddress: testMetadata().ipAddress, userAgent: "test" },
        ),
      /Password must be at least/i,
    );
  });

  test("initial administrator is created with bootstrap tokens", async () => {
    await resetInstallationRow();
    const email = `admin-${suffix}-1@test.orrbit.local`;
    const result = await createAdminAtWizardStep(email, testUsername("admin", "1"));
    assert.equal(result.user.email, email);
    assert.ok(result.tokens.accessToken);
    assert.ok(result.installationSessionToken);
    assert.ok(await prisma.user.findFirst({ where: { isInstanceOwner: true, email } }));
  });

  test("duplicate initial administrator creation is prevented", async () => {
    await resetInstallationRow();
    await installationService.startInstallation();
    await installationService.saveLanguage({ language: "en" });

    const passwordHash = await hashPassword(adminPassword);
    await prisma.user.create({
      data: {
        email: `existing-owner-${suffix}@test.orrbit.local`,
        displayName: "Existing Owner",
        username: testUsername("owner", "x"),
        usernameNormalized: testUsername("owner", "x"),
        emailVerified: true,
        emailVerifiedAt: new Date(),
        passwordHash,
        isInstanceOwner: true,
      },
    });

    await assert.rejects(
      () =>
        installationService.createInitialAdministrator(
          {
            displayName: "Install Admin",
            username: testUsername("admin", "dup"),
            email: `admin-${suffix}-dup@test.orrbit.local`,
            password: adminPassword,
            passwordConfirm: adminPassword,
          },
          { name: "test", ipAddress: testMetadata().ipAddress, userAgent: "test" },
        ),
      /instance owner already exists/i,
    );
  });

  test("instance settings are persisted through wizard steps", async () => {
    await resetInstallationRow();
    const email = `admin-${suffix}-2@test.orrbit.local`;
    const admin = await createAdminAtWizardStep(email, testUsername("admin", "2"));
    const userId = admin.user.id;

    await installationService.saveInstanceConfiguration(
      {
        instanceName: "Test Orrbit",
        description: "Integration test",
        organizationName: "Nodasys",
        timeZone: "Europe/Paris",
        dateFormat: "DMY",
        timeFormat: "24h",
      },
      userId,
    );
    await installationService.saveStorageConfiguration({ mode: "recommended" }, userId);
    await installationService.saveNetworkConfiguration({ localNetworkAccess: false }, userId);
    await installationService.saveStartupConfiguration(
      {
        startAutomatically: true,
        openAutomatically: true,
        launchFullscreen: false,
        keepRunning: true,
      },
      userId,
    );
    await installationService.saveBackupConfiguration(
      {
        automaticBackups: true,
        frequency: "daily",
        backupTime: "03:00",
        location: "orrbit_storage",
        retentionCount: 7,
      },
      userId,
    );

    const review = await installationService.getReview(userId);
    assert.equal(review.instanceName, "Test Orrbit");
    assert.equal(review.administratorEmail, email);
    assert.equal(review.administratorUsername, testUsername("admin", "2"));
  });

  test("uppercase username is rejected during setup account creation", async () => {
    await resetInstallationRow();
    await installationService.startInstallation();
    await installationService.saveLanguage({ language: "en" });
    await assert.rejects(
      () =>
        installationService.createInitialAdministrator(
          {
            displayName: "Admin",
            username: "Laxyny",
            email: `upper-${suffix}@test.orrbit.local`,
            password: adminPassword,
            passwordConfirm: adminPassword,
          },
          testMetadata(),
        ),
      /INVALID_USERNAME/i,
    );
  });

  test("seeded username is reported unavailable", async () => {
    const demo = await prisma.user.findFirst({ where: { username: "demo" } });
    if (!demo) return;
    const result = await usernameService.checkUsernameAvailability("demo");
    assert.equal(result.valid, true);
    assert.equal(result.available, false);
    assert.equal(result.reason, "USERNAME_ALREADY_USED");
  });

  test("duplicate administrator creation is idempotent for the same installation", async () => {
    await resetInstallationRow();
    const email = `admin-${suffix}-idem@test.orrbit.local`;
    const username = testUsername("admin", "idem");
    const first = await createAdminAtWizardStep(email, username);
    const second = await installationService.createInitialAdministrator(
      {
        displayName: "Install Admin",
        username,
        email,
        password: adminPassword,
        passwordConfirm: adminPassword,
      },
      testMetadata(),
    );
    assert.equal(first.user.id, second.user.id);
    const userCount = await prisma.user.count({ where: { email } });
    assert.equal(userCount, 1);
  });

  test("apply configuration fails when setup account is missing", async () => {
    await resetInstallationRow();
    await installationService.startInstallation();
    await installationService.saveLanguage({ language: "en" });
    await prisma.installation.update({
      where: { id: "default" },
      data: {
        state: "review",
        completedSteps: [
          "language",
          "administrator",
          "instance",
          "storage",
          "network",
          "startup",
          "backup",
        ],
        instanceConfig: {
          instanceName: "Broken",
          timeZone: "UTC",
          dateFormat: "DMY",
          timeFormat: "24h",
        },
        storageConfig: { mode: "recommended" },
        networkConfig: { localNetworkAccess: false },
        startupConfig: {
          startAutomatically: true,
          openAutomatically: false,
          launchFullscreen: false,
          keepRunning: true,
        },
        backupConfig: {
          automaticBackups: false,
          frequency: "manual",
          backupTime: "03:00",
          location: "orrbit_storage",
          retentionCount: 7,
        },
      },
    });

    await assert.rejects(
      () => installationService.applyInstallation(undefined),
      /account was not created/i,
    );
  });

  test("stale installation state without account is reconciled to administrator step", async () => {
    await resetInstallationRow();
    await installationService.startInstallation();
    await installationService.saveLanguage({ language: "en" });
    await prisma.installation.update({
      where: { id: "default" },
      data: {
        state: "review",
        completedSteps: ["language", "administrator", "instance"],
      },
    });

    const status = await installationService.getInstallationStatus();
    assert.equal(status.currentStep, "administrator");
    assert.equal(status.state, "administrator_creation");
  });

  test("go back moves the wizard to the previous step", async () => {
    await resetInstallationRow();
    await installationService.startInstallation();
    let status = await installationService.getInstallationStatus();
    assert.equal(status.currentStep, "language");

    status = await installationService.goBackInstallation();
    assert.equal(status.currentStep, "welcome");
    assert.equal(status.state, "not_started");

    await installationService.saveLanguage({ language: "en" });
    status = await installationService.goBackInstallation();
    assert.equal(status.currentStep, "language");
    assert.equal(status.state, "language_selection");
  });

  test("invalid storage path is rejected", async () => {
    const result = await installationService.testStorageConfiguration({
      mode: "custom",
      customPath: "../../../etc/passwd",
    });
    assert.equal(result.ok, false);
  });

  test("completed installation cannot rerun start", async () => {
    await resetInstallationRow();
    await prisma.installation.update({
      where: { id: "default" },
      data: { state: "completed", completedAt: new Date() },
    });
    await assert.rejects(() => installationService.startInstallation(), /already configured/i);
  });

  test("administrator can authenticate after bootstrap creation", async () => {
    await resetInstallationRow();
    const email = `admin-${suffix}-3@test.orrbit.local`;
    await createAdminAtWizardStep(email, testUsername("admin", "3"));

    const session = await login(
      { identifier: email, password: adminPassword },
      { name: "test", ipAddress: testMetadata().ipAddress, userAgent: "test" },
    );
    assert.ok(session.tokens);
    assert.ok(session.tokens.accessToken);
  });

  test("installation apply runs validation pipeline to completion", async () => {
    await resetInstallationRow();
    const email = `admin-${suffix}-4@test.orrbit.local`;
    const admin = await createAdminAtWizardStep(email, testUsername("admin", "4"));
    const userId = admin.user.id;

    await installationService.saveInstanceConfiguration(
      {
        instanceName: "E2E Orrbit",
        timeZone: "UTC",
        dateFormat: "DMY",
        timeFormat: "24h",
      },
      userId,
    );
    await installationService.saveStorageConfiguration({ mode: "recommended" }, userId);
    await installationService.saveNetworkConfiguration({ localNetworkAccess: false }, userId);
    await installationService.saveStartupConfiguration(
      {
        startAutomatically: true,
        openAutomatically: false,
        launchFullscreen: false,
        keepRunning: true,
      },
      userId,
    );
    await installationService.saveBackupConfiguration(
      {
        automaticBackups: false,
        frequency: "manual",
        backupTime: "03:00",
        location: "orrbit_storage",
        retentionCount: 7,
      },
      userId,
    );

    await installationService.applyInstallation(userId);

    let completed = false;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const progress = await installationService.getInstallationProgress();
      if (progress.state === "completed") {
        completed = true;
        break;
      }
      if (progress.state === "failed") {
        throw new Error(progress.failureStage ?? "Validation failed");
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    assert.equal(completed, true);
    const summary = await installationService.getCompletionSummary();
    assert.equal(summary.instanceName, "E2E Orrbit");
  });

  test("unauthorized installation reset is rejected without owner", async () => {
    await prisma.installation.update({
      where: { id: "default" },
      data: { state: "completed", completedAt: new Date() },
    });

    const passwordHash = await hashPassword(adminPassword);
    const member = await prisma.user.create({
      data: {
        email: `member-${suffix}@test.orrbit.local`,
        displayName: "Member",
        username: testUsername("member", "m"),
        usernameNormalized: testUsername("member", "m"),
        emailVerified: true,
        emailVerifiedAt: new Date(),
        passwordHash,
      },
    });

    await assert.rejects(
      () =>
        installationService.resetInstallation(member.id, {
          password: adminPassword,
          confirmation: "RESET ORRBIT",
        }),
      /instance owner/i,
    );

    await prisma.user.delete({ where: { id: member.id } });
  });
});
