import { redactSensitive } from "@orrbit/shared";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";

export async function recordSecurityAudit(input: {
  userId?: string | null;
  action: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  await prisma.securityAuditLog.create({
    data: {
      userId: input.userId ?? null,
      action: input.action,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent?.slice(0, 512) ?? null,
      metadata: redactSensitive(input.metadata ?? {}) as Prisma.InputJsonValue,
    },
  });
}
