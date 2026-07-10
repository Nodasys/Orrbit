import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { corsOrigins, isProd } from "./config/env.js";
import { errorHandler } from "./middlewares/error-handler.js";
import { registerRoutes } from "./routes/index.js";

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

  app.setErrorHandler(errorHandler);

  app.setNotFoundHandler((_request, reply) => {
    reply.status(404).send({
      error: { code: "NOT_FOUND", message: "Route not found" },
    });
  });

  await registerRoutes(app);

  return app;
}
