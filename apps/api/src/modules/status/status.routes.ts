import type { FastifyInstance } from "fastify";
import { INCIDENT_LIFECYCLE, MAINTENANCE_LIFECYCLE, STATUS_CAPABILITIES } from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { BadRequestError } from "../../lib/errors.js";
import * as statusService from "./status.service.js";

function parseHistoryDays(raw: unknown): number {
  const n = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : 30;
  if (!Number.isFinite(n)) return 30;
  return Math.min(90, Math.max(7, Math.round(n)));
}

export async function statusRoutes(app: FastifyInstance): Promise<void> {
  /** Public — no secrets, no infrastructure details. */
  app.get("/status", async (request) => {
    const query = request.query as { days?: string };
    return statusService.getPublicStatus(parseHistoryDays(query.days));
  });

  app.get(
    "/status/management/access",
    { preHandler: authenticate },
    async (request) => statusService.getStatusManagementAccess(requireUser(request).id),
  );

  app.post(
    "/status/incidents",
    { preHandler: authenticate },
    async (request, reply) => {
      const body = request.body as {
        title?: string;
        body?: string;
        affectedCapabilities?: string[];
      };
      if (!body?.title || !body?.body) throw new BadRequestError("title and body are required");
      const caps = (body.affectedCapabilities ?? []).filter((id) =>
        (STATUS_CAPABILITIES as readonly string[]).includes(id),
      );
      const incident = await statusService.createIncident(requireUser(request).id, {
        title: body.title,
        body: body.body,
        affectedCapabilities: caps as never,
      });
      return reply.status(201).send({ incident });
    },
  );

  app.post(
    "/status/incidents/:incidentId/updates",
    { preHandler: authenticate },
    async (request) => {
      const { incidentId } = request.params as { incidentId: string };
      const body = request.body as { lifecycle?: string; body?: string };
      if (!body?.lifecycle || !body?.body) {
        throw new BadRequestError("lifecycle and body are required");
      }
      if (!(INCIDENT_LIFECYCLE as readonly string[]).includes(body.lifecycle)) {
        throw new BadRequestError("Invalid lifecycle");
      }
      const incident = await statusService.updateIncident(requireUser(request).id, incidentId, {
        lifecycle: body.lifecycle as never,
        body: body.body,
      });
      return { incident };
    },
  );

  app.post(
    "/status/maintenance",
    { preHandler: authenticate },
    async (request, reply) => {
      const body = request.body as {
        title?: string;
        body?: string | null;
        affectedCapabilities?: string[];
        plannedStartAt?: string;
        plannedEndAt?: string | null;
      };
      if (!body?.title || !body?.plannedStartAt) {
        throw new BadRequestError("title and plannedStartAt are required");
      }
      const caps = (body.affectedCapabilities ?? []).filter((id) =>
        (STATUS_CAPABILITIES as readonly string[]).includes(id),
      );
      const maintenance = await statusService.createMaintenance(requireUser(request).id, {
        title: body.title,
        body: body.body ?? null,
        affectedCapabilities: caps as never,
        plannedStartAt: body.plannedStartAt,
        plannedEndAt: body.plannedEndAt ?? null,
      });
      return reply.status(201).send({ maintenance });
    },
  );

  app.patch(
    "/status/maintenance/:maintenanceId",
    { preHandler: authenticate },
    async (request) => {
      const { maintenanceId } = request.params as { maintenanceId: string };
      const body = request.body as { lifecycle?: string };
      if (!body?.lifecycle || !(MAINTENANCE_LIFECYCLE as readonly string[]).includes(body.lifecycle)) {
        throw new BadRequestError("Valid lifecycle is required");
      }
      const maintenance = await statusService.updateMaintenance(
        requireUser(request).id,
        maintenanceId,
        { lifecycle: body.lifecycle as never },
      );
      return { maintenance };
    },
  );
}
