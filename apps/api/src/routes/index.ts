import type { FastifyInstance } from "fastify";
import { authRoutes } from "../modules/auth/auth.routes.js";
import { workspaceRoutes } from "../modules/workspaces/workspace.routes.js";
import { channelRoutes } from "../modules/channels/channel.routes.js";
import { messageRoutes } from "../modules/messages/message.routes.js";
import { conversationRoutes } from "../modules/conversations/conversation.routes.js";
import { labelRoutes } from "../modules/labels/label.routes.js";
import { teamRoutes } from "../modules/teams/team.routes.js";
import { settingsRoutes } from "../modules/settings/settings.routes.js";
import { workspaceAdminRoutes } from "../modules/workspace-admin/workspace-admin.routes.js";
import { presenceRoutes } from "../modules/presence/presence.routes.js";
import { attachmentRoutes } from "../modules/attachments/attachment.routes.js";
import { linkRoutes } from "../modules/links/link-preview.routes.js";
import { searchRoutes } from "../modules/search/search.routes.js";
import { gifRoutes } from "../modules/gifs/gif.routes.js";
import { systemRoutes } from "../modules/system/system.routes.js";
import { updatesRoutes } from "../modules/updates/updates.routes.js";
import { registerHealthRoutes } from "./health.routes.js";

/** Register all HTTP routes under the /api prefix. */
export async function registerRoutes(app: FastifyInstance): Promise<void> {
  await registerHealthRoutes(app);

  await app.register(
    async (api) => {
      await api.register(authRoutes);
      await api.register(workspaceRoutes);
      await api.register(channelRoutes);
      await api.register(messageRoutes);
      await api.register(conversationRoutes);
      await api.register(labelRoutes);
      await api.register(teamRoutes);
      await api.register(settingsRoutes);
      await api.register(workspaceAdminRoutes);
      await api.register(presenceRoutes);
      await api.register(attachmentRoutes);
      await api.register(linkRoutes);
      await api.register(searchRoutes);
      await api.register(gifRoutes);
      await api.register(systemRoutes);
      await api.register(updatesRoutes);
    },
    { prefix: "/api" },
  );
}
