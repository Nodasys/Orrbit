import type { FastifyInstance } from "fastify";
import { installationSetupGuard } from "../middlewares/installation-guard.js";
import { attachmentRoutes } from "../modules/attachments/attachment.routes.js";
import { authRoutes } from "../modules/auth/auth.routes.js";
import { channelRoutes } from "../modules/channels/channel.routes.js";
import { composerRoutes } from "../modules/composer/composer.routes.js";
import {
  connectionCallbackRoutes,
  connectionRoutes,
} from "../modules/connections/connections.routes.js";
import { conversationRoutes } from "../modules/conversations/conversation.routes.js";
import {
  desktopHealthAdminRoutes,
  desktopHealthPublicRoutes,
} from "../modules/desktop-health/desktop-health.routes.js";
import { dmRoutes } from "../modules/dm/dm.routes.js";
import { e2eeRoutes } from "../modules/e2ee/e2ee.routes.js";
import { featureFlagRoutes } from "../modules/feature-flags/feature-flag.routes.js";
import { feedbackRoutes } from "../modules/feedback/feedback.routes.js";
import { gifRoutes } from "../modules/gifs/gif.routes.js";
import { installationRoutes } from "../modules/installation/installation.routes.js";
import { instanceRoutes } from "../modules/instance/instance.routes.js";
import { instanceAdminRoutes } from "../modules/instance-admin/instance-admin.routes.js";
import { labelRoutes } from "../modules/labels/label.routes.js";
import { linkRoutes } from "../modules/links/link-preview.routes.js";
import { discoveryRoutes } from "../modules/media/discovery.routes.js";
import { mediaRoutes } from "../modules/media/media.routes.js";
import { messageRoutes } from "../modules/messages/message.routes.js";
import { notificationRoutes } from "../modules/notifications/notification.routes.js";
import { operationsRoutes } from "../modules/operations/operations.routes.js";
import { presenceRoutes } from "../modules/presence/presence.routes.js";
import { profileRoutes } from "../modules/profile/profile.routes.js";
import { searchRoutes } from "../modules/search/search.routes.js";
import { settingsRoutes } from "../modules/settings/settings.routes.js";
import { statusRoutes } from "../modules/status/status.routes.js";
import { syncRoutes } from "../modules/sync/sync.routes.js";
import { systemRoutes } from "../modules/system/system.routes.js";
import { teamRoutes } from "../modules/teams/team.routes.js";
import { updatesRoutes } from "../modules/updates/updates.routes.js";
import { voiceRoutes } from "../modules/voice/voice.routes.js";
import { voiceWebhookRoutes } from "../modules/voice/voice-webhook.routes.js";
import { workspaceAdminRoutes } from "../modules/workspace-admin/workspace-admin.routes.js";
import { invitePageRoutes } from "../modules/workspaces/invite-page.routes.js";
import { workspaceRoutes } from "../modules/workspaces/workspace.routes.js";
import { registerHealthRoutes } from "./health.routes.js";

/** Register all HTTP routes under the /api prefix. */
export async function registerRoutes(app: FastifyInstance): Promise<void> {
  await registerHealthRoutes(app);
  await app.register(invitePageRoutes);
  await app.register(connectionCallbackRoutes);

  app.addHook("onRequest", installationSetupGuard);

  await app.register(
    async (api) => {
      await api.register(instanceRoutes);
      await api.register(installationRoutes);
      await api.register(authRoutes);
      await api.register(workspaceRoutes);
      await api.register(channelRoutes);
      await api.register(messageRoutes);
      await api.register(composerRoutes);
      await api.register(dmRoutes);
      await api.register(profileRoutes);
      await api.register(notificationRoutes);
      await api.register(conversationRoutes);
      await api.register(labelRoutes);
      await api.register(teamRoutes);
      await api.register(settingsRoutes);
      await api.register(workspaceAdminRoutes);
      await api.register(presenceRoutes);
      await api.register(attachmentRoutes);
      await api.register(mediaRoutes);
      await api.register(discoveryRoutes);
      await api.register(linkRoutes);
      await api.register(searchRoutes);
      await api.register(gifRoutes);
      await api.register(systemRoutes);
      await api.register(statusRoutes);
      await api.register(syncRoutes);
      await api.register(operationsRoutes);
      await api.register(featureFlagRoutes);
      await api.register(e2eeRoutes);
      await api.register(updatesRoutes);
      await api.register(voiceRoutes);
      await api.register(voiceWebhookRoutes);
      await api.register(instanceAdminRoutes);
      await api.register(feedbackRoutes);
      await api.register(connectionRoutes);
      await api.register(desktopHealthPublicRoutes);
      await api.register(desktopHealthAdminRoutes);
    },
    { prefix: "/api" },
  );
}
