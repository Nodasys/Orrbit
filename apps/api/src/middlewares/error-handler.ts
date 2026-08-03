import { Prisma } from "@prisma/client";
import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";
import { isProd } from "../config/env.js";
import { AppError } from "../lib/errors.js";
import { mapPrismaUniqueViolation } from "../lib/prisma-errors.js";
import { recordSecurityAudit } from "../lib/security-audit.js";

function zodFieldErrors(error: ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
    if (!fields[key]) fields[key] = issue.message;
  }
  return fields;
}

/** Central error handler producing a consistent { error } envelope. */
export function errorHandler(
  error: FastifyError | Error,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  if (error instanceof AppError) {
    if (error.code === "FORBIDDEN") {
      void recordSecurityAudit({
        userId: request.authUser?.id ?? null,
        action: "authorization.rejected",
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"],
        metadata: {
          method: request.method,
          path: request.routeOptions.url,
          reason: error.message.slice(0, 200),
        },
      }).catch(() => undefined);
    }
    const details =
      error.details && typeof error.details === "object"
        ? (error.details as Record<string, unknown>)
        : undefined;
    if (error.statusCode === 429 && typeof details?.retryAfterSeconds === "number") {
      reply.header("Retry-After", String(Math.max(1, Math.ceil(details.retryAfterSeconds))));
    }
    reply.status(error.statusCode).send({
      error: {
        code: typeof details?.code === "string" ? details.code : error.code,
        message: error.message,
        field: typeof details?.field === "string" ? details.field : undefined,
        details: error.details,
      },
    });
    return;
  }

  if (error instanceof ZodError) {
    const fields = zodFieldErrors(error);
    if (!isProd) {
      request.log.warn({ fields }, "Request validation failed");
    }
    reply.status(400).send({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        fields,
        details: isProd ? undefined : error.flatten(),
      },
    });
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      const mapped = mapPrismaUniqueViolation(error);
      if (mapped) {
        reply.status(409).send({
          error: {
            code: mapped.code,
            message: mapped.message,
            field: mapped.field,
          },
        });
        return;
      }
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

  const statusCode = (error as FastifyError).statusCode;
  if (typeof statusCode === "number" && statusCode < 500) {
    reply.status(statusCode).send({
      error: { code: "BAD_REQUEST", message: error.message },
    });
    return;
  }

  request.log.error(error);
  void recordSecurityAudit({
    userId: request.authUser?.id ?? null,
    action: "application.error",
    ipAddress: request.ip,
    userAgent: request.headers["user-agent"],
    metadata: {
      method: request.method,
      path: request.routeOptions.url,
      reason: "Internal server error",
    },
  }).catch(() => undefined);
  reply.status(500).send({
    error: {
      code: "INTERNAL_ERROR",
      message: isProd ? "Internal server error" : error.message,
    },
  });
}
