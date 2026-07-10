import type { FastifyInstance } from "fastify";
import {
  loginSchema,
  logoutSchema,
  refreshSchema,
  registerSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as authService from "./auth.service.js";

function sessionMetadata(request: {
  headers: Record<string, string | string[] | undefined>;
  ip: string;
}): authService.SessionMetadata {
  const userAgent = request.headers["user-agent"];
  const platform = request.headers["x-client-platform"];
  const normalizedAgent = Array.isArray(userAgent) ? userAgent[0] : userAgent;
  return {
    name: normalizedAgent?.slice(0, 80) || "Unknown device",
    userAgent: normalizedAgent?.slice(0, 512),
    platform: (Array.isArray(platform) ? platform[0] : platform)?.slice(0, 80),
    ipAddress: request.ip,
  };
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post("/auth/register", async (request, reply) => {
    const input = registerSchema.parse(request.body);
    const result = await authService.register(input, sessionMetadata(request));
    return reply.status(201).send(result);
  });

  app.post("/auth/login", async (request, reply) => {
    const input = loginSchema.parse(request.body);
    const result = await authService.login(input, sessionMetadata(request));
    return reply.send(result);
  });

  app.post("/auth/refresh", async (request, reply) => {
    const { refreshToken } = refreshSchema.parse(request.body);
    const tokens = await authService.refresh(refreshToken);
    return reply.send({ tokens });
  });

  app.post("/auth/logout", async (request, reply) => {
    const { refreshToken } = logoutSchema.parse(request.body);
    await authService.logout(refreshToken);
    return reply.status(204).send();
  });

  app.get("/auth/me", { preHandler: authenticate }, async (request, reply) => {
    const { id } = requireUser(request);
    const user = await authService.getCurrentUser(id);
    return reply.send({ user });
  });
}
