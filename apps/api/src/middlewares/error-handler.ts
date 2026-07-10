import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { AppError } from "../lib/errors.js";
import { isProd } from "../config/env.js";

/** Central error handler producing a consistent { error } envelope. */
export function errorHandler(
  error: FastifyError | Error,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  if (error instanceof AppError) {
    reply.status(error.statusCode).send({
      error: { code: error.code, message: error.message, details: error.details },
    });
    return;
  }

  if (error instanceof ZodError) {
    reply.status(400).send({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        details: error.flatten(),
      },
    });
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      reply.status(409).send({
        error: { code: "CONFLICT", message: "A record with these values already exists" },
      });
      return;
    }
    if (error.code === "P2025") {
      reply.status(404).send({
        error: { code: "NOT_FOUND", message: "Record not found" },
      });
      return;
    }
  }

  // Fastify's own validation errors carry a statusCode.
  const statusCode = (error as FastifyError).statusCode;
  if (typeof statusCode === "number" && statusCode < 500) {
    reply.status(statusCode).send({
      error: { code: "BAD_REQUEST", message: error.message },
    });
    return;
  }

  request.log.error(error);
  reply.status(500).send({
    error: {
      code: "INTERNAL_ERROR",
      message: isProd ? "Internal server error" : error.message,
    },
  });
}
