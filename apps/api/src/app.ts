import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { corsOrigins, env, isProd } from "./config/env.js";
import { errorHandler } from "./middlewares/error-handler.js";
import { registerRoutes } from "./routes/index.js";
import { AVATAR_MAX_BYTES } from "./modules/settings/avatar.service.js";
import { WORKSPACE_ICON_MAX_BYTES } from "./modules/workspaces/workspace-icon.service.js";

const apiRoot = dirname(fileURLToPath(import.meta.url));

/** Build and configure the Fastify instance (without starting to listen). */
export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: isProd
      ? true
      : {
          transport: {
            target: "pino-pretty",
            options: { colorize: true, translateTime: "HH:MM:ss" },
          },
        },
  });

  await app.register(cors, {
    origin: corsOrigins.length > 0 ? corsOrigins : true,
    credentials: true,
  });

  const storageRoot = resolve(apiRoot, "..", env.STORAGE_LOCAL_DIR);
  const avatarDir = join(storageRoot, "avatars");
  const workspaceIconDir = join(storageRoot, "workspace-icons");
  if (!existsSync(avatarDir)) {
    mkdirSync(avatarDir, { recursive: true });
  }
  if (!existsSync(workspaceIconDir)) {
    mkdirSync(workspaceIconDir, { recursive: true });
  }

  await app.register(multipart, {
    limits: {
      // Per-route request.file() can set tighter limits; this is the global ceiling.
      fileSize: Math.max(
        AVATAR_MAX_BYTES,
        WORKSPACE_ICON_MAX_BYTES,
        env.ATTACHMENTS_MAX_FILE_SIZE,
      ),
      files: 1,
    },
  });

  await app.register(fastifyStatic, {
    root: storageRoot,
    prefix: "/uploads/",
    decorateReply: false,
  });

  app.setErrorHandler(errorHandler);

  app.setNotFoundHandler((_request, reply) => {
    reply.status(404).send({
      error: { code: "NOT_FOUND", message: "Route not found" },
    });
  });

  await registerRoutes(app);

  return app;
}
