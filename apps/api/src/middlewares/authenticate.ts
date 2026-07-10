import type { FastifyReply, FastifyRequest } from "fastify";
import { UnauthorizedError } from "../lib/errors.js";
import { verifyAccessToken } from "../lib/tokens.js";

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
  try {
    const payload = verifyAccessToken(token);
    request.authUser = { id: payload.sub, email: payload.email };
  } catch {
    throw new UnauthorizedError("Invalid or expired access token");
  }
}

/** Helper to read the authenticated user or throw if missing. */
export function requireUser(request: FastifyRequest): { id: string; email: string } {
  if (!request.authUser) {
    throw new UnauthorizedError();
  }
  return request.authUser;
}
