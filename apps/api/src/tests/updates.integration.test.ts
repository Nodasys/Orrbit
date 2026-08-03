import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { hashPassword } from "../lib/password.js";
import { prisma } from "../lib/prisma.js";
import { isUpdateAdministrator } from "../lib/update-admin.js";

const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
let ownerId = "";
let memberId = "";
let workspaceId = "";

before(async () => {
  const passwordHash = await hashPassword("UpdatesTest123456!");
  const ownerUsername = `upd_owner_${suffix}`.slice(0, 24).toLowerCase();
  const memberUsername = `upd_member_${suffix}`.slice(0, 24).toLowerCase();
  const [owner, member] = await Promise.all([
    prisma.user.create({
      data: {
        email: `updates-owner-${suffix}@test.orrbit.local`,
        displayName: "Updates Owner",
        username: ownerUsername,
        usernameNormalized: ownerUsername,
        emailVerified: true,
        emailVerifiedAt: new Date(),
        passwordHash,
      },
    }),
    prisma.user.create({
      data: {
        email: `updates-member-${suffix}@test.orrbit.local`,
        displayName: "Updates Member",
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
      name: `Updates tests ${suffix}`,
      slug: `updates-tests-${suffix}`,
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
  await prisma.user.deleteMany({
    where: { id: { in: [ownerId, memberId].filter(Boolean) } },
  });
  await prisma.$disconnect();
});

test("workspace owners are update administrators", async () => {
  assert.equal(await isUpdateAdministrator(ownerId), true);
});

test("regular members are not update administrators", async () => {
  assert.equal(await isUpdateAdministrator(memberId), false);
});
