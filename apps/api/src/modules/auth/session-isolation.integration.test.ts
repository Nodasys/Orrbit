/**
 * Session isolation: login creates distinct UserSessions; revoke disconnects only that session.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { hashRefreshToken } from "../../lib/tokens.js";
import { prisma } from "../../lib/prisma.js";
import { assertDestructiveTestDatabase } from "../../tests/destructive-test-database.js";
import { login, refresh } from "../auth/auth.service.js";
import { revokeOtherSessions, revokeSession } from "../settings/session.service.js";

assertDestructiveTestDatabase();

test("interactive logins create separate sessions and revoke stays scoped", async () => {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const password = "Password123!";
  const { hashPassword } = await import("../../lib/password.js");
  const passwordHash = await hashPassword(password);
  const user = await prisma.user.create({
    data: {
      email: `session-${suffix}@example.invalid`,
      username: `session_${suffix}`,
      usernameNormalized: `session_${suffix}`,
      passwordHash,
      emailVerifiedAt: new Date(),
    },
  });

  try {
    const deviceA = await login(
      { identifier: user.email, password },
      {
        name: "Device A",
        userAgent: "session-test-a",
        platform: "test",
        ipAddress: "127.0.0.1",
      },
    );
    const deviceB = await login(
      { identifier: user.email, password },
      {
        name: "Device B",
        userAgent: "session-test-b",
        platform: "test",
        ipAddress: "127.0.0.1",
      },
    );
    assert.ok(deviceA.tokens);
    assert.ok(deviceB.tokens);

    const tokenA = await prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(deviceA.tokens!.refreshToken) },
    });
    const tokenB = await prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(deviceB.tokens!.refreshToken) },
    });
    assert.ok(tokenA.sessionId);
    assert.ok(tokenB.sessionId);
    assert.notEqual(tokenA.sessionId, tokenB.sessionId);

    const rotated = await refresh(deviceA.tokens!.refreshToken);
    const tokenA2 = await prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hashRefreshToken(rotated.refreshToken) },
    });
    assert.equal(tokenA2.sessionId, tokenA.sessionId);

    await revokeSession(user.id, tokenA.sessionId!);
    await assert.rejects(() => refresh(rotated.refreshToken), /revoked|expired|invalid/i);

    const stillB = await refresh(deviceB.tokens!.refreshToken);
    assert.ok(stillB.refreshToken);

    const revokedCount = await revokeOtherSessions(user.id, tokenB.sessionId!);
    assert.equal(revokedCount, 0);

    const stillAlive = await refresh(stillB.refreshToken);
    assert.ok(stillAlive.refreshToken);
  } finally {
    await prisma.user.deleteMany({ where: { id: user.id } });
  }
});
