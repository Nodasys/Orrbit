import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../../lib/prisma.js";

const SESSION_TTL_MS = 4 * 60 * 60 * 1000;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function generateInstallationSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function createInstallationSession(userId: string): Promise<string> {
  const token = generateInstallationSessionToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await prisma.installationSession.deleteMany({ where: { userId } });
  await prisma.installationSession.create({
    data: { userId, tokenHash, expiresAt },
  });

  return token;
}

export async function validateInstallationSession(
  token: string | undefined,
): Promise<{ userId: string } | null> {
  if (!token) return null;
  const session = await prisma.installationSession.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { userId: true, expiresAt: true },
  });
  if (!session || session.expiresAt < new Date()) return null;
  return { userId: session.userId };
}

export async function invalidateInstallationSessions(): Promise<void> {
  await prisma.installationSession.deleteMany({});
}

export async function touchInstallationSession(token: string): Promise<void> {
  await prisma.installationSession.updateMany({
    where: { tokenHash: hashToken(token) },
    data: { expiresAt: new Date(Date.now() + SESSION_TTL_MS) },
  });
}
