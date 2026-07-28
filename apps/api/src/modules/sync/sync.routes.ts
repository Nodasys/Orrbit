import type { FastifyInstance } from "fastify";
import {
  confirmSyncCursorSchema,
  syncEventsQuerySchema,
  syncScopeParamsSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as sync from "./sync.service.js";

export async function syncRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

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
