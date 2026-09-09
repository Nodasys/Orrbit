import {
  channelNotifyOverrideSchema,
  followThreadSchema,
  markChannelReadSchema,
  markReadSchema,
  muteTargetSchema,
  notificationIdParamSchema,
  workspaceNotifyOverrideSchema,
} from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { NotFoundError } from "../../lib/errors.js";
import { requireChannelAccess, requireWorkspaceMembership } from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import {
  getNotificationPreferences,
  updateNotificationPreferences,
} from "../settings/preferences.service.js";
import {
  dismissNotification,
  dismissReadNotifications,
  listNotifications,
  markNotificationsRead,
  muteTarget,
  unmuteTarget,
} from "./notification.service.js";
import {
  getUnreadSummary,
  markChannelRead,
  markEverythingRead,
  markWorkspaceRead,
} from "./unread.service.js";

export async function notificationRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/notifications", async (request) => {
    const user = requireUser(request);
    return listNotifications(user.id, request.query);
  });

  app.get("/notifications/unread-summary", async (request) => {
    const user = requireUser(request);
    return { summary: await getUnreadSummary(user.id) };
  });

  app.post("/notifications/read", async (request) => {
    const user = requireUser(request);
    const body = markReadSchema.parse(request.body);
    return { summary: await markNotificationsRead(user.id, body) };
  });

  app.post("/notifications/:notificationId/dismiss", async (request) => {
    const user = requireUser(request);
    const { notificationId } = notificationIdParamSchema.parse(request.params);
    await dismissNotification(user.id, notificationId);
    return { ok: true };
  });

  app.post("/notifications/clear-read", async (request) => {
    const user = requireUser(request);
    const cleared = await dismissReadNotifications(user.id);
    return { ok: true, cleared };
  });

  app.post("/channels/:channelId/read", async (request) => {
    const user = requireUser(request);
    const channelId = (request.params as { channelId: string }).channelId;
    const body = markChannelReadSchema.parse(request.body ?? {});
    return { summary: await markChannelRead(user.id, channelId, body.lastReadMessageId) };
  });

  app.post("/workspaces/:workspaceId/read", async (request) => {
    const user = requireUser(request);
    const workspaceId = (request.params as { workspaceId: string }).workspaceId;
    return { summary: await markWorkspaceRead(user.id, workspaceId) };
  });

  app.post("/notifications/read-all", async (request) => {
    const user = requireUser(request);
    return { summary: await markEverythingRead(user.id) };
  });

  app.post("/workspaces/:workspaceId/mute", async (request) => {
    const user = requireUser(request);
    const workspaceId = (request.params as { workspaceId: string }).workspaceId;
    const body = muteTargetSchema.parse(request.body ?? {});
    await muteTarget(user.id, "workspace", workspaceId, body.minutes);
    return { ok: true };
  });

  app.delete("/workspaces/:workspaceId/mute", async (request) => {
    const user = requireUser(request);
    const workspaceId = (request.params as { workspaceId: string }).workspaceId;
    await unmuteTarget(user.id, "workspace", workspaceId);
    return { ok: true };
  });

  app.post("/channels/:channelId/mute", async (request) => {
    const user = requireUser(request);
    const channelId = (request.params as { channelId: string }).channelId;
    const body = muteTargetSchema.parse(request.body ?? {});
    await muteTarget(user.id, "channel", channelId, body.minutes);
    return { ok: true };
  });

  app.delete("/channels/:channelId/mute", async (request) => {
    const user = requireUser(request);
    const channelId = (request.params as { channelId: string }).channelId;
    await unmuteTarget(user.id, "channel", channelId);
    return { ok: true };
  });

  app.put("/workspaces/:workspaceId/notification-settings", async (request) => {
    const user = requireUser(request);
    const workspaceId = (request.params as { workspaceId: string }).workspaceId;
    const body = workspaceNotifyOverrideSchema.parse(request.body);
    await requireWorkspaceMembership(user.id, workspaceId);
    const prefs = await getNotificationPreferences(user.id);
    const next = {
      ...prefs,
      workspaceOverrides: { ...prefs.workspaceOverrides, [workspaceId]: body.mode },
    };
    return { preferences: await updateNotificationPreferences(user.id, next) };
  });

  app.put("/channels/:channelId/notification-settings", async (request) => {
    const user = requireUser(request);
    const channelId = (request.params as { channelId: string }).channelId;
    const body = channelNotifyOverrideSchema.parse(request.body);
    await requireChannelAccess(user.id, channelId);
    const prefs = await getNotificationPreferences(user.id);
    const next = {
      ...prefs,
      channelOverrides: { ...prefs.channelOverrides, [channelId]: body.mode },
    };
    return { preferences: await updateNotificationPreferences(user.id, next) };
  });

  app.put("/threads/:threadRootMessageId/follow", async (request) => {
    const user = requireUser(request);
    const threadRootMessageId = (request.params as { threadRootMessageId: string })
      .threadRootMessageId;
    const body = followThreadSchema.parse(request.body);
    const root = await prisma.message.findFirst({
      where: { id: threadRootMessageId, deletedAt: null, parentId: null },
      select: { id: true, channelId: true },
    });
    if (!root) throw new NotFoundError("Thread not found");
    await requireChannelAccess(user.id, root.channelId);
    await prisma.threadParticipant.upsert({
      where: {
        userId_threadRootMessageId: { userId: user.id, threadRootMessageId },
      },
      create: {
        userId: user.id,
        threadRootMessageId,
        following: body.following,
      },
      update: { following: body.following },
    });
    return { following: body.following };
  });
}
