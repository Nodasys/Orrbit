import {
  CLIENT_CAPABILITIES,
  confirmSyncCursorSchema,
  syncEventsQuerySchema,
  syncScopeParamsSchema,
} from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { ServiceUnavailableError } from "../../lib/errors.js";
import { getInstalledVersion } from "../../lib/version.js";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import {
  assertClientCapability,
  clientDescriptorFromHeaders,
} from "../compatibility/compatibility.service.js";
import { isFeatureEnabled } from "../feature-flags/feature-flag.service.js";
import * as sync from "./sync.service.js";

export async function syncRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);
  app.addHook("preHandler", async (request) => {
    assertClientCapability(request.headers, CLIENT_CAPABILITIES.EVENT_STREAM_SYNC);
    const descriptor = clientDescriptorFromHeaders(request.headers);
    if (
      !(await isFeatureEnabled("eventStreamSync", {
        userId: requireUser(request).id,
        platform: descriptor.platform,
        channel: descriptor.channel,
        clientVersion: descriptor.clientVersion,
        capabilities: descriptor.capabilities,
        backendVersion: getInstalledVersion(),
      }))
    ) {
      throw new ServiceUnavailableError(
        "Event-stream synchronization is temporarily unavailable; use normal refresh",
        "EVENT_STREAM_SYNC_DISABLED",
      );
    }
  });

  app.get("/sync/scopes", async (request) => ({
    scopes: await sync.listSyncScopes(requireUser(request).id),
  }));

  app.get("/sync/:scopeKind/:scopeId/events", async (request, reply) => {
    const { scopeKind, scopeId } = syncScopeParamsSchema.parse(request.params);
    const { after, limit } = syncEventsQuerySchema.parse(request.query);
    const result = await sync.listSyncEvents(
      requireUser(request).id,
      scopeKind,
      scopeId,
      after,
      limit,
    );
    if ("resetRequired" in result) return reply.status(410).send(result);
    return result;
  });

  app.get("/sync/:scopeKind/:scopeId/snapshot", async (request) => {
    const { scopeKind, scopeId } = syncScopeParamsSchema.parse(request.params);
    return sync.getSyncSnapshot(requireUser(request).id, scopeKind, scopeId);
  });

  app.post("/sync/cursors", async (request, reply) => {
    const body = confirmSyncCursorSchema.parse(request.body);
    await sync.confirmSyncCursor({
      userId: requireUser(request).id,
      kind: body.scopeKind,
      scopeId: body.scopeId,
      deviceId: body.deviceId,
      sequence: body.sequence,
    });
    return reply.status(204).send();
  });

  app.get("/sync/entities/:entityType/:entityId", async (request) => {
    const { entityType, entityId } = request.params as {
      entityType: string;
      entityId: string;
    };
    return {
      entity: await sync.getSyncEntity(requireUser(request).id, entityType, entityId),
    };
  });
}
