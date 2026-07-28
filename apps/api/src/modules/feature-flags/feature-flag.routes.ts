import type { FastifyInstance } from "fastify";
import { workspaceIdParamSchema } from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { loadInstanceAuthSubject } from "../../lib/instance-authorization.js";
import { requireWorkspaceMembership } from "../../lib/permissions.js";
import { getInstalledVersion } from "../../lib/version.js";
import { clientDescriptorFromHeaders } from "../compatibility/compatibility.service.js";
import { getFeatureFlagSnapshot } from "./feature-flag.service.js";

export async function featureFlagRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/features", async (request) => {
    const userId = requireUser(request).id;
    const query = workspaceIdParamSchema.partial().parse(request.query);
    if (query.workspaceId) await requireWorkspaceMembership(userId, query.workspaceId);
    const [descriptor, subject] = await Promise.all([
      clientDescriptorFromHeaders(request.headers),
      loadInstanceAuthSubject(userId),
    ]);
    return {
      snapshot: await getFeatureFlagSnapshot({
        userId,
        workspaceId: query.workspaceId,
        platform: descriptor.platform,
        channel: descriptor.channel,
        clientVersion: descriptor.clientVersion,
        capabilities: descriptor.capabilities,
        backendVersion: getInstalledVersion(),
        internalTester: subject.isInstanceOwner,
      }),
    };
  });
}
