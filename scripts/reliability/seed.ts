import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { hashPassword } from "../../apps/api/src/lib/password.js";
import { prisma } from "../../apps/api/src/lib/prisma.js";
import { ensureBuiltinInstanceRoles } from "../../apps/api/src/modules/instance-admin/instance-roles.seed.js";
import { assertSafeTarget } from "./core.js";

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !/test/i.test(new URL(databaseUrl).pathname)) {
    throw new Error("Reliability seeding requires DATABASE_URL with a test-named database");
  }

  assertSafeTarget({
    environment: process.env.ORRBIT_RELIABILITY_ENV,
    targetUrl: process.env.ORRBIT_RELIABILITY_TARGET_URL,
    allowedHosts: process.env.ORRBIT_RELIABILITY_ALLOWED_HOSTS,
    armed: process.env.ORRBIT_RELIABILITY_ARMED,
  });

  const count = Math.max(2, Math.min(20, Number(process.env.ORRBIT_RELIABILITY_USER_COUNT ?? 4)));
  const password =
    process.env.ORRBIT_RELIABILITY_ACCOUNT_PASSWORD ??
    `Reliability-${randomBytes(18).toString("base64url")}!`;
  const output = resolve(
    process.env.ORRBIT_RELIABILITY_ACCOUNTS_FILE ??
      resolve("data/reliability/disposable-accounts.json"),
  );
  const suffix = "reliability";
  const passwordHash = await hashPassword(password);

  try {
    await ensureBuiltinInstanceRoles();
    await prisma.installation.upsert({
      where: { id: "default" },
      create: { id: "default", state: "completed", registrationPolicy: "disabled" },
      update: { state: "completed", registrationPolicy: "disabled" },
    });
    const users = [];
    for (let index = 1; index <= count; index += 1) {
      const email = `${suffix}-${index}@test.orrbit.local`;
      const username = `${suffix}_${index}`;
      users.push(
        await prisma.user.upsert({
          where: { email },
          create: {
            email,
            username,
            usernameNormalized: username,
            displayName: `Reliability User ${index}`,
            passwordHash,
            emailVerified: true,
            emailVerifiedAt: new Date(),
            onboardingCompletedAt: new Date(),
          },
          update: {
            passwordHash,
            accountState: "active",
            disabledAt: null,
            deletedAt: null,
          },
        }),
      );
    }
    const workspace = await prisma.workspace.upsert({
      where: { slug: "reliability-fixture" },
      create: {
        name: "Reliability Fixture",
        slug: "reliability-fixture",
        ownerId: users[0]!.id,
      },
      update: { ownerId: users[0]!.id },
    });
    for (const [index, user] of users.entries()) {
      await prisma.workspaceMember.upsert({
        where: { workspaceId_userId: { workspaceId: workspace.id, userId: user.id } },
        create: {
          workspaceId: workspace.id,
          userId: user.id,
          role: index === 0 ? "owner" : "member",
        },
        update: { role: index === 0 ? "owner" : "member" },
      });
    }
    const channel =
      (await prisma.channel.findFirst({
        where: { workspaceId: workspace.id, name: "load-test" },
      })) ??
      (await prisma.channel.create({
        data: {
          workspaceId: workspace.id,
          name: "load-test",
          type: "public",
          createdById: users[0]!.id,
        },
      }));
    await mkdir(dirname(output), { recursive: true });
    await writeFile(
      output,
      `${JSON.stringify(
        users.map((user, index) => ({
          email: user.email,
          password,
          devices: index === 0 ? 2 : 1,
        })),
        null,
        2,
      )}\n`,
      { encoding: "utf8", mode: 0o600 },
    );
    console.log(
      JSON.stringify({
        users: users.length,
        workspaceId: workspace.id,
        channelId: channel.id,
        accountsFile: output,
      }),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
