import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { DesktopCrashReport } from "@orrbit/shared";
import { ForbiddenError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { assertDestructiveTestDatabase } from "../../tests/destructive-test-database.js";
import {
  crashSignature,
  getHealthSummary,
  getRolloutStatus,
  haltRollout,
  installationHash,
  recordCrashReports,
  recordVersionStart,
  resumeRollout,
} from "./desktop-health.service.js";

assertDestructiveTestDatabase();

const is = (type: new (...args: never[]) => Error) => (error: unknown) => error instanceof type;

function crash(installationId: string, version: string, extra: Partial<DesktopCrashReport> = {}) {
  return {
    id: randomUUID(),
    installationId,
    appVersion: version,
    channel: "development",
    platform: "win32",
    arch: "x64",
    kind: "main-fatal",
    process: "main",
    message: "TypeError: Cannot read properties of undefined (reading 'id')",
    stack: "TypeError: boom\n    at render (app.asar/out/main/index.js:10:5)",
    occurredAt: new Date().toISOString(),
    safeMode: false,
    ...extra,
  } satisfies DesktopCrashReport;
}

test("crash reports are scrubbed, grouped, and halt a version that crashes too often", async () => {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const version = `9.8.7-t${suffix}`;
  const makeUser = (label: "owner" | "member") =>
    prisma.user.create({
      data: {
        email: `health-${label}-${suffix}@example.invalid`,
        username: `dh_${label}_${suffix}`,
        usernameNormalized: `dh_${label}_${suffix}`,
        displayName: label,
        passwordHash: "integration-test-only",
        isInstanceOwner: label === "owner",
      },
    });
  const [owner, member] = await Promise.all([makeUser("owner"), makeUser("member")]);
  const installs = Array.from({ length: 6 }, () => randomUUID());
  const [a, b, c] = installs as [string, string, string];

  try {
    for (const installationId of installs) {
      await recordVersionStart({
        installationId,
        appVersion: version,
        channel: "development",
        platform: "win32",
        arch: "x64",
      });
    }
    // Starting again the same version keeps one row per installation.
    await recordVersionStart({
      installationId: a,
      appVersion: version,
      channel: "development",
      platform: "win32",
      arch: "x64",
    });
    assert.equal(
      await prisma.desktopVersionStart.count({ where: { appVersion: version } }),
      installs.length,
    );

    const first = crash(a, version, {
      message:
        "ENOENT C:\\Users\\Kevin\\AppData\\x for kevin@example.com id 2f1c9a3e-1b2c-4d5e-8f90-123456789abc",
    });
    assert.equal(await recordCrashReports([first]), 1);
    assert.equal(await recordCrashReports([first]), 0, "a resent report is kept once");
    const stored = await prisma.desktopCrashReport.findUniqueOrThrow({ where: { id: first.id } });
    assert.equal(stored.installationHash, installationHash(a));
    assert.ok(!stored.message.includes("Kevin"));
    assert.ok(!stored.message.includes("kevin@example.com"));
    assert.ok(!stored.message.includes("2f1c9a3e"));
    assert.ok(stored.message.includes("<user>"));

    // One in six is under the default 25% bar.
    assert.deepEqual(
      (await getRolloutStatus("development")).haltedVersions.includes(version),
      false,
    );

    // A renderer error does not count against the rollout.
    await recordCrashReports([crash(b, version, { kind: "renderer-error", process: "renderer" })]);
    assert.equal((await getRolloutStatus("development")).haltedVersions.includes(version), false);

    // Two in six crashed: the rollout stops.
    await recordCrashReports([crash(c, version)]);
    assert.ok((await getRolloutStatus("development")).haltedVersions.includes(version));
    const halt = await prisma.desktopRolloutHalt.findUniqueOrThrow({
      where: { channel_version: { channel: "development", version } },
    });
    assert.equal(halt.reason, "auto");

    await assert.rejects(() => getHealthSummary(member.id, 14), is(ForbiddenError));
    await assert.rejects(
      () => resumeRollout(member.id, "development", version),
      is(ForbiddenError),
    );

    const summary = await getHealthSummary(owner.id, 14);
    const row = summary.versions.find((item) => item.version === version);
    assert.ok(row);
    assert.equal(row.installations, 6);
    assert.equal(row.crashedInstallations, 2);
    assert.equal(row.reports, 3);
    assert.equal(row.halted?.reason, "auto");
    const group = summary.groups.find(
      (item) => item.signature === crashSignature({ ...crash(c, version) }),
    );
    assert.ok(group, "identical crashes share one group");
    assert.equal(group.installations, 1);

    await resumeRollout(owner.id, "development", version);
    assert.equal((await getRolloutStatus("development")).haltedVersions.includes(version), false);
    await haltRollout(owner.id, "development", version);
    const manual = await prisma.desktopRolloutHalt.findUniqueOrThrow({
      where: { channel_version: { channel: "development", version } },
    });
    assert.equal(manual.reason, "manual");
  } finally {
    await prisma.desktopCrashReport.deleteMany({ where: { appVersion: version } });
    await prisma.desktopVersionStart.deleteMany({ where: { appVersion: version } });
    await prisma.desktopRolloutHalt.deleteMany({ where: { version } });
    await prisma.user.deleteMany({ where: { id: { in: [owner.id, member.id] } } });
  }
});
