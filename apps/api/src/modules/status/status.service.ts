import {
  aggregateOverallStatus,
  type ComponentStatus,
  computeUptimePercent,
  type DayStatus,
  dayStatusFromOverall,
  INSTANCE_PERMISSIONS,
  type IncidentLifecycle,
  type MaintenanceLifecycle,
  mapHealthToComponents,
  overallMessageKey,
  type PublicStatusDTO,
  STATUS_CAPABILITIES,
  type StatusCapabilityId,
  type StatusDaySummaryDTO,
  type StatusIncidentDTO,
  type StatusMaintenanceDTO,
  type StatusManagementAccessDTO,
} from "@orrbit/shared";
import { env } from "../../config/env.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { hasPermission, loadInstanceAuthSubject } from "../../lib/instance-authorization.js";
import { prisma } from "../../lib/prisma.js";
import { emitStatusUpdated } from "../../websocket/emitter.js";
import { getSystemHealth } from "../system/system.service.js";
import { readIpv6Status } from "./ipv6-status.js";

const PLAIN_TEXT = /[<>]/g;

function sanitizeText(value: string, max: number): string {
  const cleaned = value.replace(PLAIN_TEXT, "").trim();
  if (!cleaned) throw new BadRequestError("Text is required");
  return cleaned.slice(0, max);
}

function parseCapabilities(raw: unknown): StatusCapabilityId[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (id): id is StatusCapabilityId =>
      typeof id === "string" && (STATUS_CAPABILITIES as readonly string[]).includes(id),
  );
}

function utcDateString(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

async function resolveContext(): Promise<PublicStatusDTO["context"]> {
  const installation = await prisma.installation.findUnique({ where: { id: "default" } });
  const config = (installation?.instanceConfig ?? null) as {
    instanceName?: string;
    operatorName?: string;
    cloudHostingEnabled?: boolean;
  } | null;
  const instanceName =
    (typeof config?.instanceName === "string" && config.instanceName.trim()) || "Orrbit";
  const operatorName =
    (typeof config?.operatorName === "string" && config.operatorName.trim()) || null;
  const central = Boolean(config?.cloudHostingEnabled);
  return {
    type: central ? "central" : "self_hosted",
    instanceName,
    operatorName,
    labelKey: central ? "status.context.central" : "status.context.selfHosted",
  };
}

function toIncidentDto(row: {
  id: string;
  title: string;
  lifecycle: string;
  affectedCapabilities: unknown;
  startedAt: Date;
  resolvedAt: Date | null;
  updatedAt: Date;
  updates?: Array<{
    id: string;
    lifecycle: string;
    body: string;
    createdAt: Date;
  }>;
}): StatusIncidentDTO {
  return {
    id: row.id,
    title: row.title,
    lifecycle: row.lifecycle as IncidentLifecycle,
    affectedCapabilities: parseCapabilities(row.affectedCapabilities),
    startedAt: row.startedAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    updates: (row.updates ?? []).map((u) => ({
      id: u.id,
      lifecycle: u.lifecycle as IncidentLifecycle,
      body: u.body,
      createdAt: u.createdAt.toISOString(),
    })),
  };
}

function toMaintenanceDto(row: {
  id: string;
  title: string;
  body: string | null;
  lifecycle: string;
  affectedCapabilities: unknown;
  plannedStartAt: Date;
  plannedEndAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
}): StatusMaintenanceDTO {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    lifecycle: row.lifecycle as MaintenanceLifecycle,
    affectedCapabilities: parseCapabilities(row.affectedCapabilities),
    plannedStartAt: row.plannedStartAt.toISOString(),
    plannedEndAt: row.plannedEndAt?.toISOString() ?? null,
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

async function buildHistory(days: number): Promise<StatusDaySummaryDTO[]> {
  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  const startKey = utcDateString(start);

  const rows = await prisma.statusDailySummary.findMany({
    where: { date: { gte: startKey } },
    orderBy: { date: "asc" },
  });
  const byDate = new Map(rows.map((r) => [r.date, r]));

  const out: StatusDaySummaryDTO[] = [];
  for (let i = 0; i < days; i += 1) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    const key = utcDateString(d);
    const row = byDate.get(key);
    if (row) {
      out.push({
        date: key,
        overall: row.overall as DayStatus,
        incidentCount: row.incidentCount,
        title: row.title,
        hasMonitoringCoverage: row.hasMonitoringCoverage,
      });
    } else {
      out.push({
        date: key,
        overall: "no_data",
        incidentCount: 0,
        title: null,
        hasMonitoringCoverage: false,
      });
    }
  }
  return out;
}

async function upsertTodaySummary(
  overall: ReturnType<typeof dayStatusFromOverall>,
  title: string | null,
  incidentCount: number,
): Promise<void> {
  const date = utcDateString();
  await prisma.statusDailySummary.upsert({
    where: { date },
    create: {
      date,
      overall,
      title,
      incidentCount,
      hasMonitoringCoverage: true,
    },
    update: {
      overall,
      title,
      incidentCount,
      hasMonitoringCoverage: true,
    },
  });
}

export async function getPublicStatus(historyDays = 30): Promise<PublicStatusDTO> {
  const days = Math.min(90, Math.max(7, historyDays));
  const context = await resolveContext();
  const health = await getSystemHealth();

  const healthComponents = mapHealthToComponents({
    applicationOk: health.checks.find((c) => c.name === "application")?.status === "ok",
    dataOk: health.checks.find((c) => c.name === "data_store")?.status === "ok",
    cacheOk: health.checks.find((c) => c.name === "cache")?.status === "ok",
    storageOk: health.checks.find((c) => c.name === "persistent_storage")?.status === "ok",
  });

  const [activeIncidents, activeMaintenance, recentIncidents] = await Promise.all([
    prisma.statusIncident.findMany({
      where: { lifecycle: { not: "resolved" } },
      include: { updates: { orderBy: { createdAt: "asc" } } },
      orderBy: { startedAt: "desc" },
      take: 20,
    }),
    prisma.statusMaintenance.findMany({
      where: { lifecycle: { in: ["scheduled", "in_progress"] } },
      orderBy: { plannedStartAt: "asc" },
      take: 20,
    }),
    prisma.statusIncident.findMany({
      where: {
        OR: [
          { lifecycle: { not: "resolved" } },
          { resolvedAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } },
        ],
      },
      include: { updates: { orderBy: { createdAt: "asc" } } },
      orderBy: { startedAt: "desc" },
      take: 30,
    }),
  ]);

  const now = Date.now();
  const maintenanceActive = activeMaintenance.some((m) => {
    if (m.lifecycle === "in_progress") return true;
    if (m.lifecycle !== "scheduled") return false;
    const start = m.plannedStartAt.getTime();
    return start <= now + 60 * 60 * 1000 && start >= now - 60 * 60 * 1000;
  });

  // Human incidents can worsen capability status without exposing internal causes.
  const rank: Record<ComponentStatus, number> = {
    operational: 0,
    delayed: 1,
    degraded: 2,
    partially_unavailable: 3,
    under_maintenance: 3,
    unavailable: 4,
    unknown: 0,
  };
  const componentMap = new Map(
    healthComponents.map((c) => [
      c.id,
      {
        id: c.id,
        status: c.status,
        message: null as string | null,
      },
    ]),
  );
  for (const incident of activeIncidents) {
    for (const cap of parseCapabilities(incident.affectedCapabilities)) {
      const current = componentMap.get(cap);
      if (!current) continue;
      const next: ComponentStatus = incident.lifecycle === "monitoring" ? "delayed" : "degraded";
      if (rank[next] > rank[current.status]) {
        componentMap.set(cap, {
          id: cap,
          status: next,
          message: incident.title,
        });
      }
    }
  }
  for (const m of activeMaintenance) {
    if (m.lifecycle !== "in_progress") continue;
    for (const cap of parseCapabilities(m.affectedCapabilities)) {
      componentMap.set(cap, {
        id: cap,
        status: "under_maintenance",
        message: m.title,
      });
    }
  }

  const components = STATUS_CAPABILITIES.map((id) => {
    const c = componentMap.get(id)!;
    return {
      id,
      status: c.status,
      message: c.message,
    };
  });

  const overallStatus = aggregateOverallStatus({
    components,
    hasActiveMaintenance:
      maintenanceActive || activeMaintenance.some((m) => m.lifecycle === "in_progress"),
    hasActiveIncident: activeIncidents.length > 0,
  });

  await upsertTodaySummary(
    dayStatusFromOverall(overallStatus),
    activeIncidents[0]?.title ?? activeMaintenance[0]?.title ?? null,
    activeIncidents.length,
  );
  const history = await buildHistory(days);
  const covered = history.filter((d) => d.hasMonitoringCoverage).length;
  const dataCoverage = covered === 0 ? "none" : covered < history.length * 0.5 ? "partial" : "full";

  return {
    context,
    overallStatus,
    overallMessageKey: overallMessageKey(overallStatus),
    updatedAt: new Date().toISOString(),
    components,
    activeIncidents: recentIncidents.map(toIncidentDto),
    scheduledMaintenance: activeMaintenance.map(toMaintenanceDto),
    history,
    historyDays: days,
    uptimePercent: computeUptimePercent(history),
    dataCoverage,
    ipv6: await readIpv6Status(env.IPV6_KEEPALIVE_LOG),
  };
}

export async function getStatusManagementAccess(
  userId: string,
): Promise<StatusManagementAccessDTO> {
  const subject = await loadInstanceAuthSubject(userId);
  return {
    canViewManagement: hasPermission(subject, INSTANCE_PERMISSIONS.VIEW_STATUS_MANAGEMENT),
    canManageIncidents: hasPermission(subject, INSTANCE_PERMISSIONS.MANAGE_STATUS_INCIDENTS),
    canManageMaintenance: hasPermission(subject, INSTANCE_PERMISSIONS.MANAGE_STATUS_MAINTENANCE),
  };
}

async function requireIncidentManager(userId: string): Promise<void> {
  const access = await getStatusManagementAccess(userId);
  if (!access.canManageIncidents) {
    throw new ForbiddenError("You do not have permission to manage status incidents");
  }
}

async function requireMaintenanceManager(userId: string): Promise<void> {
  const access = await getStatusManagementAccess(userId);
  if (!access.canManageMaintenance) {
    throw new ForbiddenError("You do not have permission to manage status maintenance");
  }
}

export async function createIncident(
  userId: string,
  input: { title: string; body: string; affectedCapabilities: StatusCapabilityId[] },
): Promise<StatusIncidentDTO> {
  await requireIncidentManager(userId);
  const title = sanitizeText(input.title, 160);
  const body = sanitizeText(input.body, 1000);
  const caps = input.affectedCapabilities.filter((id) =>
    (STATUS_CAPABILITIES as readonly string[]).includes(id),
  );
  const row = await prisma.statusIncident.create({
    data: {
      title,
      affectedCapabilities: caps,
      createdByUserId: userId,
      updates: {
        create: {
          lifecycle: "investigating",
          body,
          createdByUserId: userId,
        },
      },
    },
    include: { updates: { orderBy: { createdAt: "asc" } } },
  });
  emitStatusUpdated();
  return toIncidentDto(row);
}

export async function updateIncident(
  userId: string,
  incidentId: string,
  input: { lifecycle: IncidentLifecycle; body: string },
): Promise<StatusIncidentDTO> {
  await requireIncidentManager(userId);
  const body = sanitizeText(input.body, 1000);
  const existing = await prisma.statusIncident.findUnique({ where: { id: incidentId } });
  if (!existing) throw new NotFoundError("Incident not found");

  const resolvedAt = input.lifecycle === "resolved" ? new Date() : null;
  const row = await prisma.statusIncident.update({
    where: { id: incidentId },
    data: {
      lifecycle: input.lifecycle,
      resolvedAt: input.lifecycle === "resolved" ? resolvedAt : existing.resolvedAt,
      updates: {
        create: {
          lifecycle: input.lifecycle,
          body,
          createdByUserId: userId,
        },
      },
    },
    include: { updates: { orderBy: { createdAt: "asc" } } },
  });
  emitStatusUpdated();
  return toIncidentDto(row);
}

export async function createMaintenance(
  userId: string,
  input: {
    title: string;
    body?: string | null;
    affectedCapabilities: StatusCapabilityId[];
    plannedStartAt: string;
    plannedEndAt?: string | null;
  },
): Promise<StatusMaintenanceDTO> {
  await requireMaintenanceManager(userId);
  const title = sanitizeText(input.title, 160);
  const body = input.body ? sanitizeText(input.body, 1000) : null;
  const start = new Date(input.plannedStartAt);
  if (Number.isNaN(start.getTime())) throw new BadRequestError("Invalid planned start");
  const end = input.plannedEndAt ? new Date(input.plannedEndAt) : null;
  const row = await prisma.statusMaintenance.create({
    data: {
      title,
      body,
      affectedCapabilities: input.affectedCapabilities.filter((id) =>
        (STATUS_CAPABILITIES as readonly string[]).includes(id),
      ),
      plannedStartAt: start,
      plannedEndAt: end && !Number.isNaN(end.getTime()) ? end : null,
      createdByUserId: userId,
    },
  });
  emitStatusUpdated();
  return toMaintenanceDto(row);
}

export async function updateMaintenance(
  userId: string,
  maintenanceId: string,
  input: { lifecycle: MaintenanceLifecycle },
): Promise<StatusMaintenanceDTO> {
  await requireMaintenanceManager(userId);
  const existing = await prisma.statusMaintenance.findUnique({ where: { id: maintenanceId } });
  if (!existing) throw new NotFoundError("Maintenance not found");
  const now = new Date();
  const row = await prisma.statusMaintenance.update({
    where: { id: maintenanceId },
    data: {
      lifecycle: input.lifecycle,
      startedAt:
        input.lifecycle === "in_progress" ? (existing.startedAt ?? now) : existing.startedAt,
      completedAt:
        input.lifecycle === "completed" || input.lifecycle === "cancelled"
          ? now
          : existing.completedAt,
    },
  });
  emitStatusUpdated();
  return toMaintenanceDto(row);
}
