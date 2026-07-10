import {
  notificationPreferencesSchema,
  type NotificationPreferencesInput,
  type UpdatePreferencesInput,
} from "@orrbit/shared";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { recordAuditEvent } from "./audit.service.js";

const DEFAULT_NOTIFICATIONS = notificationPreferencesSchema.parse({});

export async function getPreferences(userId: string) {
  const value = await prisma.userPreference.findUnique({ where: { userId } });
  return {
    version: value?.version ?? 1,
    preferences: (value?.preferences ?? {}) as Record<string, unknown>,
    updatedAt: value?.updatedAt.toISOString() ?? null,
  };
}

export async function updatePreferences(
  userId: string,
  input: UpdatePreferencesInput,
) {
  const value = await prisma.userPreference.upsert({
    where: { userId },
    create: {
      userId,
      version: input.version,
      preferences: input.preferences as Prisma.InputJsonObject,
    },
    update: {
      version: input.version,
      preferences: input.preferences as Prisma.InputJsonObject,
    },
  });
  await recordAuditEvent({
    actorId: userId,
    action: "settings.preferences_updated",
    targetType: "user",
    targetId: userId,
  });
  return {
    version: value.version,
    preferences: value.preferences as Record<string, unknown>,
    updatedAt: value.updatedAt.toISOString(),
  };
}

export async function getNotificationPreferences(
  userId: string,
): Promise<NotificationPreferencesInput> {
  const row = await prisma.notificationPreference.findUnique({ where: { userId } });
  const parsed = notificationPreferencesSchema.safeParse(row?.preferences ?? {});
  return parsed.success ? parsed.data : DEFAULT_NOTIFICATIONS;
}

export async function updateNotificationPreferences(
  userId: string,
  preferences: NotificationPreferencesInput,
): Promise<NotificationPreferencesInput> {
  await prisma.notificationPreference.upsert({
    where: { userId },
    create: {
      userId,
      preferences: preferences as unknown as Prisma.InputJsonObject,
    },
    update: {
      preferences: preferences as unknown as Prisma.InputJsonObject,
    },
  });
  await recordAuditEvent({
    actorId: userId,
    action: "settings.notifications_updated",
    targetType: "user",
    targetId: userId,
  });
  return preferences;
}
