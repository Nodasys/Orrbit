import {
  CALL_NOTIFICATION_TYPES,
  INVITE_NOTIFICATION_TYPES,
  MENTION_NOTIFICATION_TYPES,
  MESSAGE_NOTIFICATION_TYPES,
  NOTIFICATION_RETENTION,
  SECURITY_NOTIFICATION_TYPES,
} from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 86_400_000);
}

/**
 * Bounded notification row cleanup. Never touches messages.
 * Returns number of deleted notification rows.
 */
export async function cleanupExpiredNotifications(batchSize = 200): Promise<number> {
  const limit = Math.min(Math.max(batchSize, 1), NOTIFICATION_RETENTION.batchSize);
  const transientCutoff = daysAgo(NOTIFICATION_RETENTION.transientDays);
  const readTransientCutoff = daysAgo(NOTIFICATION_RETENTION.readTransientDays);
  const importantCutoff = daysAgo(NOTIFICATION_RETENTION.importantDays);
  const dismissedCutoff = daysAgo(NOTIFICATION_RETENTION.dismissedDays);
  const securityTypes = [...SECURITY_NOTIFICATION_TYPES];

  const candidates = await prisma.notification.findMany({
    where: {
      OR: [
        { dismissedAt: { not: null, lt: dismissedCutoff } },
        {
          type: { in: securityTypes },
          createdAt: { lt: importantCutoff },
          readAt: { not: null },
        },
        {
          type: { notIn: securityTypes },
          readAt: { not: null },
          createdAt: { lt: readTransientCutoff },
        },
        {
          type: { notIn: securityTypes },
          readAt: null,
          createdAt: { lt: transientCutoff },
        },
      ],
    },
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  if (!candidates.length) return 0;
  const result = await prisma.notification.deleteMany({
    where: { id: { in: candidates.map((row) => row.id) } },
  });
  return result.count;
}

export function notificationTypesForTab(
  tab: "all" | "mentions" | "conversations" | "messages" | "calls" | "invites" | "other",
): string[] | null {
  switch (tab) {
    case "mentions":
      return [...MENTION_NOTIFICATION_TYPES];
    case "messages":
      return [...MESSAGE_NOTIFICATION_TYPES];
    case "calls":
      return [...CALL_NOTIFICATION_TYPES];
    case "invites":
      return [...INVITE_NOTIFICATION_TYPES];
    case "other":
      return [...SECURITY_NOTIFICATION_TYPES];
    default:
      return null;
  }
}
