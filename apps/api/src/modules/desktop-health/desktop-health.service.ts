import { createHash } from "node:crypto";
import {
  DESKTOP_FATAL_CRASH_KINDS,
  DESKTOP_HEALTH_LIMITS,
  type DesktopCrashGroupDTO,
  type DesktopCrashReport,
  type DesktopHealthChannel,
  type DesktopHealthSummaryDTO,
  type DesktopRolloutStatusDTO,
  type DesktopVersionHealthDTO,
  type DesktopVersionStart,
  hasAnyPermission,
  INSTANCE_PERMISSIONS,
  scrubCrashText,
} from "@orrbit/shared";
import { env } from "../../config/env.js";
import { ForbiddenError } from "../../lib/errors.js";
import { loadInstanceAuthSubject } from "../../lib/instance-authorization.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";

const VIEW_PERMISSIONS = [
  INSTANCE_PERMISSIONS.MANAGE_INSTANCE,
  INSTANCE_PERMISSIONS.VIEW_DIAGNOSTICS,
  INSTANCE_PERMISSIONS.MANAGE_UPDATES,
] as const;
const MANAGE_PERMISSIONS = [
  INSTANCE_PERMISSIONS.MANAGE_INSTANCE,
  INSTANCE_PERMISSIONS.MANAGE_UPDATES,
] as const;

const REPORT_RETENTION_DAYS = 30;
const START_RETENTION_DAYS = 90;
/** Crash rates look at installations seen within this window. */
const RATE_WINDOW_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The raw installation id never reaches the database. */
export function installationHash(installationId: string): string {
  return createHash("sha256").update(`orrbit-desktop:${installationId}`).digest("hex");
}

/** Groups the same crash across installations: kind, process, message and top frames. */
export function crashSignature(report: {
  kind: string;
  process: string;
  message: string;
  stack?: string | null;
}): string {
  const message = report.message
    .replace(/\b\d+\b/g, "N")
    .replace(/0x[0-9a-f]+/gi, "0x")
    .slice(0, 200);
  const frames = (report.stack ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("at "))
    .slice(0, 3)
    .map((line) => line.replace(/:\d+:\d+\)?$/, ""))
    .join("|");
  return createHash("sha256")
    .update(`${report.kind}\n${report.process}\n${message}\n${frames}`)
    .digest("hex");
}

export async function getDesktopHealthAccess(
  userId: string,
): Promise<{ canView: boolean; canManage: boolean }> {
  try {
    const subject = await loadInstanceAuthSubject(userId);
    if (subject.disabledAt) return { canView: false, canManage: false };
    return {
      canView: hasAnyPermission(subject, VIEW_PERMISSIONS),
      canManage: hasAnyPermission(subject, MANAGE_PERMISSIONS),
    };
  } catch {
    return { canView: false, canManage: false };
  }
}

async function requireAccess(userId: string, level: "view" | "manage"): Promise<void> {
  const access = await getDesktopHealthAccess(userId);
  if (level === "view" ? !access.canView : !access.canManage) {
    throw new ForbiddenError("Insufficient permissions");
  }
}

/** Old rows go at most once an hour, on the back of new reports. */
async function pruneOccasionally(): Promise<void> {
  try {
    const claimed = await redis.set("orrbit:desktop-health:prune", "1", "EX", 3600, "NX");
    if (claimed !== "OK") return;
  } catch {
    return;
  }
  const now = Date.now();
  await prisma.desktopCrashReport.deleteMany({
    where: { receivedAt: { lt: new Date(now - REPORT_RETENTION_DAYS * DAY_MS) } },
  });
  await prisma.desktopVersionStart.deleteMany({
    where: { lastSeenAt: { lt: new Date(now - START_RETENTION_DAYS * DAY_MS) } },
  });
}

export async function recordVersionStart(input: DesktopVersionStart): Promise<void> {
  const hash = installationHash(input.installationId);
  const now = new Date();
  await prisma.desktopVersionStart.upsert({
    where: {
      installationHash_appVersion_channel: {
        installationHash: hash,
        appVersion: input.appVersion,
        channel: input.channel,
      },
    },
    create: {
      installationHash: hash,
      appVersion: input.appVersion,
      channel: input.channel,
      platform: input.platform,
      arch: input.arch,
      firstSeenAt: now,
      lastSeenAt: now,
    },
    update: { lastSeenAt: now },
  });
}

export async function recordCrashReports(reports: DesktopCrashReport[]): Promise<number> {
  const rows = reports.map((report) => {
    const message = scrubCrashText(report.message, DESKTOP_HEALTH_LIMITS.MESSAGE_MAX);
    const stack = report.stack
      ? scrubCrashText(report.stack, DESKTOP_HEALTH_LIMITS.STACK_MAX)
      : null;
    return {
      id: report.id,
      installationHash: installationHash(report.installationId),
      appVersion: report.appVersion,
      channel: report.channel,
      platform: report.platform,
      arch: report.arch,
      osVersion: report.osVersion ?? null,
      electronVersion: report.electronVersion ?? null,
      kind: report.kind,
      process: report.process,
      signature: crashSignature({ ...report, message, stack }),
      message,
      stack,
      uptimeSeconds: report.uptimeSeconds ?? null,
      safeMode: report.safeMode,
      // A wrong clock must not hide a report from the recent window.
      occurredAt: new Date(Math.min(Date.parse(report.occurredAt), Date.now())),
    };
  });
  // A report sent twice (the answer got lost) keeps its first copy.
  const created = await prisma.desktopCrashReport.createMany({ data: rows, skipDuplicates: true });

  const fatal = new Map<string, { channel: DesktopHealthChannel; version: string }>();
  for (const report of reports) {
    if (DESKTOP_FATAL_CRASH_KINDS.includes(report.kind)) {
      fatal.set(`${report.channel}:${report.appVersion}`, {
        channel: report.channel,
        version: report.appVersion,
      });
    }
  }
  for (const { channel, version } of fatal.values()) {
    await haltIfUnhealthy(channel, version);
  }
  void pruneOccasionally().catch(() => undefined);
  return created.count;
}

interface VersionCounts {
  installations: number;
  crashedInstallations: number;
  reports: number;
}

async function versionCounts(
  channel: string,
  version: string,
  since: Date,
): Promise<VersionCounts> {
  const [installations, crashed, reports] = await Promise.all([
    prisma.desktopVersionStart.count({
      where: { channel, appVersion: version, lastSeenAt: { gte: since } },
    }),
    prisma.desktopCrashReport.findMany({
      where: {
        channel,
        appVersion: version,
        receivedAt: { gte: since },
        kind: { in: [...DESKTOP_FATAL_CRASH_KINDS] },
      },
      distinct: ["installationHash"],
      select: { installationHash: true },
    }),
    prisma.desktopCrashReport.count({
      where: { channel, appVersion: version, receivedAt: { gte: since } },
    }),
  ]);
  return { installations, crashedInstallations: crashed.length, reports };
}

/** A crash before the first working window still counts that installation. */
function crashRate(counts: VersionCounts): number {
  const base = Math.max(counts.installations, counts.crashedInstallations);
  return base === 0 ? 0 : counts.crashedInstallations / base;
}

export async function haltIfUnhealthy(
  channel: DesktopHealthChannel,
  version: string,
): Promise<boolean> {
  const counts = await versionCounts(
    channel,
    version,
    new Date(Date.now() - RATE_WINDOW_DAYS * DAY_MS),
  );
  const base = Math.max(counts.installations, counts.crashedInstallations);
  if (base < env.DESKTOP_HALT_MIN_INSTALLATIONS) return false;
  const rate = crashRate(counts);
  if (rate < env.DESKTOP_HALT_CRASH_RATE) return false;
  const existing = await prisma.desktopRolloutHalt.findUnique({
    where: { channel_version: { channel, version } },
  });
  if (existing) return false;
  await prisma.desktopRolloutHalt.create({
    data: {
      channel,
      version,
      reason: "auto",
      detail: `${counts.crashedInstallations} of ${base} installations crashed`,
    },
  });
  console.warn(
    `[desktop-health] rollout of ${version} on ${channel} halted: ${counts.crashedInstallations}/${base} installations crashed`,
  );
  return true;
}

export async function getRolloutStatus(
  channel: DesktopHealthChannel,
): Promise<DesktopRolloutStatusDTO> {
  const halts = await prisma.desktopRolloutHalt.findMany({
    where: { channel },
    select: { version: true },
    orderBy: { haltedAt: "desc" },
    take: 50,
  });
  return { channel, haltedVersions: halts.map((halt) => halt.version) };
}

export async function haltRollout(
  userId: string,
  channel: DesktopHealthChannel,
  version: string,
): Promise<void> {
  await requireAccess(userId, "manage");
  await prisma.desktopRolloutHalt.upsert({
    where: { channel_version: { channel, version } },
    create: { channel, version, reason: "manual", haltedById: userId },
    update: {},
  });
}

export async function resumeRollout(
  userId: string,
  channel: DesktopHealthChannel,
  version: string,
): Promise<void> {
  await requireAccess(userId, "manage");
  await prisma.desktopRolloutHalt.deleteMany({ where: { channel, version } });
}

export async function getHealthSummary(
  userId: string,
  days: number,
): Promise<DesktopHealthSummaryDTO> {
  await requireAccess(userId, "view");
  const since = new Date(Date.now() - days * DAY_MS);

  const [startGroups, reportGroups, halts] = await Promise.all([
    prisma.desktopVersionStart.groupBy({
      by: ["appVersion", "channel"],
      where: { lastSeenAt: { gte: since } },
    }),
    prisma.desktopCrashReport.groupBy({
      by: ["appVersion", "channel"],
      where: { receivedAt: { gte: since } },
    }),
    prisma.desktopRolloutHalt.findMany(),
  ]);
  const keys = new Map<string, { version: string; channel: string }>();
  for (const row of [...startGroups, ...reportGroups]) {
    keys.set(`${row.channel}:${row.appVersion}`, { version: row.appVersion, channel: row.channel });
  }
  for (const halt of halts) {
    keys.set(`${halt.channel}:${halt.version}`, { version: halt.version, channel: halt.channel });
  }

  const versions: DesktopVersionHealthDTO[] = [];
  for (const { version, channel } of keys.values()) {
    const counts = await versionCounts(channel, version, since);
    const halt = halts.find((item) => item.channel === channel && item.version === version);
    versions.push({
      version,
      channel: channel as DesktopHealthChannel,
      ...counts,
      crashRate: crashRate(counts),
      halted: halt
        ? { reason: halt.reason === "auto" ? "auto" : "manual", at: halt.haltedAt.toISOString() }
        : null,
    });
  }
  versions.sort(
    (a, b) => compareVersions(b.version, a.version) || a.channel.localeCompare(b.channel),
  );

  const signatures = await prisma.desktopCrashReport.groupBy({
    by: ["signature"],
    where: { receivedAt: { gte: since } },
    _count: { _all: true },
    _min: { receivedAt: true },
    _max: { receivedAt: true },
    orderBy: { _count: { signature: "desc" } },
    take: 30,
  });
  const groups: DesktopCrashGroupDTO[] = [];
  for (const group of signatures) {
    const [sample, installs, versionRows] = await Promise.all([
      prisma.desktopCrashReport.findFirst({
        where: { signature: group.signature },
        orderBy: { receivedAt: "desc" },
      }),
      prisma.desktopCrashReport.findMany({
        where: { signature: group.signature, receivedAt: { gte: since } },
        distinct: ["installationHash"],
        select: { installationHash: true },
      }),
      prisma.desktopCrashReport.findMany({
        where: { signature: group.signature, receivedAt: { gte: since } },
        distinct: ["appVersion"],
        select: { appVersion: true },
      }),
    ]);
    if (!sample) continue;
    groups.push({
      signature: group.signature,
      kind: sample.kind as DesktopCrashGroupDTO["kind"],
      process: sample.process as DesktopCrashGroupDTO["process"],
      message: sample.message,
      stack: sample.stack,
      count: group._count._all,
      installations: installs.length,
      versions: versionRows.map((row) => row.appVersion).sort((a, b) => compareVersions(b, a)),
      firstSeenAt: (group._min.receivedAt ?? sample.receivedAt).toISOString(),
      lastSeenAt: (group._max.receivedAt ?? sample.receivedAt).toISOString(),
    });
  }

  return {
    days,
    versions,
    groups,
    haltPolicy: {
      minInstallations: env.DESKTOP_HALT_MIN_INSTALLATIONS,
      crashRate: env.DESKTOP_HALT_CRASH_RATE,
    },
  };
}

function compareVersions(a: string, b: string): number {
  const parse = (value: string) =>
    value.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const left = parse(a);
  const right = parse(b);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
