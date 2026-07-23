import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { prisma } from "../lib/prisma.js";
import { ensureBuiltinInstanceRoles } from "../modules/instance-admin/instance-roles.seed.js";
import { completeOnboarding, login, register } from "../modules/auth/auth.service.js";
import { verifyEmail } from "../modules/auth/email-verification.service.js";
import { confirmPasswordReset } from "../modules/auth/password-recovery.service.js";

const suffix = Date.now().toString(36);
const email = `entry-${suffix}@example.test`;
const username = `entry_${suffix}`;
const operationKey = `registration-${suffix}-abcdefghijklmnop`;
const invitedEmail = `invited-${suffix}@example.test`;
let workspaceId: string | null = null;

describe("entry account lifecycle", { concurrency: 1 }, () => {
  before(async () => {
    await ensureBuiltinInstanceRoles();
    await prisma.installation.upsert({
      where: { id: "default" },
      create: { id: "default", registrationPolicy: "open" },
      update: { registrationPolicy: "open" },
    });
  });

  after(async () => {
    if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } });
    await prisma.registrationOperation.deleteMany({
      where: { email: { in: [email, invitedEmail, `rejected-${suffix}@example.test`] } },
    });
    await prisma.user.deleteMany({ where: { email: invitedEmail } });
    const user = await prisma.user.findUnique({ where: { email } });
    if (user) await prisma.user.delete({ where: { id: user.id } });
    await prisma.$disconnect();
  });

  test("concurrent retries create one account and remain usable", async () => {
    const input = {
      username,
      displayName: "Entry Test",
      email,
      password: "Correct horse battery staple 42!",
      passwordConfirm: "Correct horse battery staple 42!",
      operationKey,
      acceptedTerms: true as const,
    };
    const metadata = { name: "Test device", ipAddress: `entry-${suffix}` };

    const [first, second] = await Promise.all([
      register(input, metadata),
      register(input, metadata),
    ]);

    assert.equal(first.user.id, second.user.id);
    assert.ok(first.tokens);
    assert.ok(second.tokens);
    const persistedUser = await prisma.user.findUniqueOrThrow({ where: { email } });
    assert.ok(persistedUser.termsAcceptedAt);
    assert.equal(persistedUser.termsVersion, "2026-07");
    assert.equal(await prisma.user.count({ where: { email } }), 1);
    assert.equal(
      await prisma.registrationOperation.count({ where: { operationKey } }),
      1,
    );

    const signedIn = await login({ identifier: email, password: input.password }, metadata);
    assert.equal(signedIn.user.id, first.user.id);
    assert.ok(signedIn.tokens);

    await prisma.user.update({
      where: { id: first.user.id },
      data: { usernameNormalized: `legacy_${suffix}` },
    });
    const signedInWithVisibleUsername = await login(
      { identifier: username, password: input.password },
      metadata,
    );
    assert.equal(signedInWithVisibleUsername.user.id, first.user.id);

    const resetToken = `reset-${suffix}-abcdefghijklmnop`;
    await prisma.passwordResetToken.create({
      data: {
        userId: first.user.id,
        tokenHash: createHash("sha256").update(resetToken).digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const nextPassword = "Correct horse battery staple 84!";
    await confirmPasswordReset(resetToken, nextPassword, metadata);
    await assert.rejects(
      confirmPasswordReset(resetToken, "Correct horse battery staple 126!", metadata),
    );
    assert.equal(
      await prisma.userSession.count({
        where: { userId: first.user.id, revokedAt: null },
      }),
      0,
    );
    const signedInAfterReset = await login(
      { identifier: email, password: nextPassword },
      metadata,
    );
    assert.equal(signedInAfterReset.user.id, first.user.id);

    const verificationToken = `verify-${suffix}-abcdefghijklmnop`;
    await prisma.user.update({
      where: { id: first.user.id },
      data: { emailVerified: false, emailVerifiedAt: null, accountState: "pending_verification" },
    });
    await prisma.emailVerificationToken.create({
      data: {
        userId: first.user.id,
        tokenHash: createHash("sha256").update(verificationToken).digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const [verifiedFirst, verifiedSecond] = await Promise.all([
      verifyEmail(verificationToken, metadata),
      verifyEmail(verificationToken, metadata),
    ]);
    assert.equal(verifiedFirst.id, verifiedSecond.id);
    assert.equal(verifiedFirst.accountState, "active");

    const workspace = await prisma.workspace.create({
      data: {
        name: `Entry invite ${suffix}`,
        slug: `entry-invite-${suffix}`,
        ownerId: first.user.id,
        members: { create: { userId: first.user.id, role: "owner" } },
      },
    });
    workspaceId = workspace.id;
    const invitationToken = `invite-${suffix}-abcdefghijklmnop`;
    const invitation = await prisma.workspaceInvite.create({
      data: {
        workspaceId,
        code: invitationToken,
        createdById: first.user.id,
        maxUses: 1,
      },
    });
    const invited = await register(
      {
        ...input,
        username: `invited_${suffix}`,
        displayName: "Invited Test",
        email: invitedEmail,
        operationKey: `invited-${suffix}-abcdefghijklmnop`,
        invitationToken,
      },
      metadata,
    );
    assert.equal(
      await prisma.workspaceMember.count({
        where: { workspaceId, userId: invited.user.id },
      }),
      1,
    );
    assert.equal(
      await prisma.workspaceInviteAcceptance.count({
        where: { inviteId: invitation.id, userId: invited.user.id },
      }),
      1,
    );
    assert.equal(
      (await prisma.workspaceInvite.findUniqueOrThrow({ where: { id: invitation.id } }))
        .usesCount,
      1,
    );
    const rejectedEmail = `rejected-${suffix}@example.test`;
    await assert.rejects(
      register(
        {
          ...input,
          username: `rejected_${suffix}`,
          displayName: "Rejected Test",
          email: rejectedEmail,
          operationKey: `rejected-${suffix}-abcdefghijklmnop`,
          invitationToken,
        },
        metadata,
      ),
    );
    assert.equal(await prisma.user.count({ where: { email: rejectedEmail } }), 0);

    const onboarded = await completeOnboarding(first.user.id, 1);
    assert.equal(onboarded.onboardingVersion, 1);
    assert.ok(onboarded.onboardingCompletedAt);
  });
});
