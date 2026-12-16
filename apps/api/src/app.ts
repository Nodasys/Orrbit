import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { redactText } from "@orrbit/shared";
import Fastify, { type FastifyInstance } from "fastify";
import { corsOrigins, env, isProd } from "./config/env.js";
import { increment, observe } from "./lib/metrics.js";
import { isPublicUploadPath } from "./lib/public-upload-path.js";
import { errorHandler } from "./middlewares/error-handler.js";
import { assertClientWritesCompatible } from "./modules/compatibility/compatibility.service.js";
import { GROUP_ICON_MAX_BYTES } from "./modules/dm/group-icon.service.js";
import { assertWritesAllowed } from "./modules/operations/operations.service.js";
import { AVATAR_MAX_BYTES } from "./modules/settings/avatar.service.js";
import { WORKSPACE_ICON_MAX_BYTES } from "./modules/workspaces/workspace-icon.service.js";
import { registerRoutes } from "./routes/index.js";

const apiRoot = dirname(fileURLToPath(import.meta.url));

/** Build and configure the Fastify instance (without starting to listen). */
export async function buildApp(): Promise<FastifyInstance> {
  const logger = {
    serializers: {
      req(request: { method?: string; url?: string }) {
        return {
          method: request.method,
          url: redactText(request.url ?? ""),
        };
      },
    },
  };
  const app = Fastify({
    // Only the direct peer, the reverse proxy in front of the API.
    trustProxy: env.TRUST_PROXY ? (_address, hop) => hop < 1 : false,
    logger: isProd
      ? logger
      : {
          ...logger,
          transport: {
            target: "pino-pretty",
            options: { colorize: true, translateTime: "HH:MM:ss" },
          },
        },
  });

  app.addContentTypeParser(
    "application/webhook+json",
    { parseAs: "string", bodyLimit: 256_000 },
    (_request, body, done) => done(null, body),
  );

  const requestStarted = new WeakMap<object, number>();
  app.addHook("onRequest", async (request) => {
    requestStarted.set(request, performance.now());
    if (
      !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
      !request.url.startsWith("/api/operations/") &&
      !request.url.startsWith("/api/auth/") &&
      !request.url.startsWith("/api/installation/") &&
      request.url !== "/api/voice/webhook"
    ) {
      await assertWritesAllowed();
      await assertClientWritesCompatible(request.headers);
    }
  });
  app.addHook("onResponse", async (request, reply) => {
    const route = request.routeOptions.url || "unmatched";
    const labels = {
      method: request.method,
      route,
      status: String(reply.statusCode),
    };
    increment("orrbit_http_requests_total", labels);
    if (reply.statusCode >= 500) increment("orrbit_http_errors_total", labels);
    const started = requestStarted.get(request);
    if (started !== undefined) {
      observe("orrbit_http_request_duration_seconds", (performance.now() - started) / 1000, {
        method: request.method,
        route,
      });
    }
  });

  await app.register(cors, {
    origin: corsOrigins.length > 0 ? corsOrigins : isProd ? false : true,
    credentials: true,
  });

  const storageRoot = resolve(apiRoot, "..", env.STORAGE_LOCAL_DIR);
  const avatarDir = join(storageRoot, "avatars");
  const workspaceIconDir = join(storageRoot, "workspace-icons");
  const groupIconDir = join(storageRoot, "dm-group-icons");
  if (!existsSync(avatarDir)) {
    mkdirSync(avatarDir, { recursive: true });
  }
  if (!existsSync(workspaceIconDir)) {
    mkdirSync(workspaceIconDir, { recursive: true });
  }
  if (!existsSync(groupIconDir)) {
    mkdirSync(groupIconDir, { recursive: true });
  }

  await app.register(multipart, {
    limits: {
      // Per-route request.file() can set tighter limits; this is the global ceiling.
      fileSize: Math.max(
        AVATAR_MAX_BYTES,
        WORKSPACE_ICON_MAX_BYTES,
        GROUP_ICON_MAX_BYTES,
        env.ATTACHMENTS_MAX_FILE_SIZE,
      ),
      files: 1,
    },
  });

  await app.register(fastifyStatic, {
    root: storageRoot,
    prefix: "/uploads/",
    decorateReply: false,
    // Only profile/workspace artwork is public. Message media always uses authenticated routes.
    allowedPath: isPublicUploadPath,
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
