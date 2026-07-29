import type { FastifyReply, FastifyRequest } from "fastify";
import { UnauthorizedError } from "../lib/errors.js";
import { verifyAccessToken } from "../lib/tokens.js";
import { prisma } from "../lib/prisma.js";

/**
 * Fastify preHandler that requires a valid Bearer access token and attaches the
 * authenticated user to the request.
 */
export async function authenticate(
  request: FastifyRequest,
  _reply: FastifyReply,
): Promise<void> {
  const header = request.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    throw new UnauthorizedError("Missing or malformed Authorization header");
  }

  const token = header.slice("Bearer ".length).trim();
  let payload: ReturnType<typeof verifyAccessToken>;
  try {
    payload = verifyAccessToken(token);
  } catch {
    throw new UnauthorizedError("Invalid or expired access token");
  }

  // New access tokens are session-bound so revocation/logout takes effect
  // immediately. Legacy tokens without `sid` remain valid only for their short
  // access-token TTL, preserving a safe migration path for existing sessions.
  const user = payload.sid
    ? (
        await prisma.userSession.findFirst({
          where: {
            id: payload.sid,
            userId: payload.sub,
            revokedAt: null,
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
          select: { user: true },
        })
      )?.user
    : await prisma.user.findUnique({ where: { id: payload.sub } });
  if (
    !user ||
    user.deletedAt ||
    user.disabledAt ||
    user.accountState !== "active"
  ) {
    throw new UnauthorizedError("Session is no longer valid");
  }
  request.authUser = {
    id: payload.sub,
    email: payload.email,
    sessionId: payload.sid,
  };
}

/** Helper to read the authenticated user or throw if missing. */
export function requireUser(request: FastifyRequest): {
  id: string;
  email: string;
  sessionId?: string;
} {
  if (!request.authUser) {
    throw new UnauthorizedError();
  }
  return request.authUser;
}
