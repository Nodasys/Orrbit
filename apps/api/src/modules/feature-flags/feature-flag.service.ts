import { createHash } from "node:crypto";
import { z } from "zod";
import {
  CLIENT_CAPABILITIES,
  compareSemVerStrings,
  type ClientCapability,
  type FeatureFlagDefinitionDTO,
  type FeatureFlagSnapshotDTO,
} from "@orrbit/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { emitFeatureFlagsChanged } from "../../websocket/emitter.js";

const CACHE_MS = 2_000;
const SNAPSHOT_MS = 5 * 60_000;

const capabilityValues = Object.values(CLIENT_CAPABILITIES) as [
  ClientCapability,
  ...ClientCapability[],
];

export const featureFlagRuleSchema = z
  .object({
    enabled: z.boolean(),
    platforms: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
    channels: z.array(z.enum(["stable", "beta", "internal"])).max(3).optional(),
    minimumClientVersion: z.string().trim().max(40).optional(),
    maximumClientVersion: z.string().trim().max(40).optional(),
    minimumBackendVersion: z.string().trim().max(40).optional(),
    accountIds: z.array(z.string().uuid()).max(500).optional(),
    workspaceIds: z.array(z.string().uuid()).max(500).optional(),
    internalTestersOnly: z.boolean().optional(),
    rolloutPercentage: z.number().min(0).max(100).optional(),
    rolloutBy: z.enum(["account", "workspace"]).default("account"),
  })
  .strict();

export type FeatureFlagRule = z.infer<typeof featureFlagRuleSchema>;

export interface FeatureFlagContext {
  userId?: string | null;
  workspaceId?: string | null;
  platform?: string;
  channel?: "stable" | "beta" | "internal";
  clientVersion?: string;
  backendVersion: string;
  capabilities?: readonly ClientCapability[];
  internalTester?: boolean;
}

interface FlagRow {
  id: string;
  description: string;
  owner: string;
  defaultValue: boolean;
  safeFallback: boolean;
  scope: string;
  rules: Prisma.JsonValue;
  requiredCapabilities: Prisma.JsonValue;
  expiresAt: Date | null;
  reviewAt: Date | null;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}

const safeDefaults: Record<string, boolean> = {
  backendCompatibility: false,
  eventStreamSync: false,
  experimentalSearch: false,
  interactiveNotifications: false,
  largeUploads: false,
  linkPreviews: false,
  mediaProcessing: false,
  resumableUploads: false,
  videoCalls: false,
  voiceCalls: false,
  e2eeFoundationEnabled: false,
  e2eeProtocolSpikeEnabled: false,
  e2eeDirectMessageCreationEnabled: false,
};

export function safeFeatureFlagDefault(id: string): boolean {
  return safeDefaults[id] ?? false;
}

let cached: { rows: FlagRow[]; expiresAt: number } | null = null;

function parseRules(value: Prisma.JsonValue): FeatureFlagRule[] {
  const parsed = z.array(featureFlagRuleSchema).max(100).safeParse(value);
  return parsed.success ? parsed.data : [];
}

function parseCapabilities(value: Prisma.JsonValue): ClientCapability[] {
  const parsed = z.array(z.enum(capabilityValues)).max(capabilityValues.length).safeParse(value);
  return parsed.success ? parsed.data : [];
}

function includesAll(
  actual: readonly ClientCapability[] | undefined,
  required: readonly ClientCapability[],
): boolean {
  const set = new Set(actual ?? []);
  return required.every((item) => set.has(item));
}

export function deterministicRolloutBucket(flagId: string, subjectId: string): number {
  const digest = createHash("sha256").update(`${flagId}:${subjectId}`).digest();
  return digest.readUInt32BE(0) % 10_000;
}

function versionMatches(
  actual: string | undefined,
  minimum?: string,
  maximum?: string,
): boolean {
  if (!minimum && !maximum) return true;
  if (!actual) return false;
  const minimumComparison = minimum ? compareSemVerStrings(actual, minimum) : 0;
  const maximumComparison = maximum ? compareSemVerStrings(actual, maximum) : 0;
  return (
    (!minimum || (minimumComparison !== null && minimumComparison >= 0)) &&
    (!maximum || (maximumComparison !== null && maximumComparison <= 0))
  );
}

function ruleMatches(flagId: string, rule: FeatureFlagRule, context: FeatureFlagContext): boolean {
  if (rule.platforms && !rule.platforms.includes(context.platform ?? "unknown")) return false;
  if (rule.channels && !rule.channels.includes(context.channel ?? "stable")) return false;
  if (
    !versionMatches(
      context.clientVersion,
      rule.minimumClientVersion,
      rule.maximumClientVersion,
    )
  ) {
    return false;
  }
  if (
    !versionMatches(
      context.backendVersion,
      rule.minimumBackendVersion,
      undefined,
    )
  ) {
    return false;
  }
  if (rule.accountIds && (!context.userId || !rule.accountIds.includes(context.userId))) {
    return false;
  }
  if (
    rule.workspaceIds &&
    (!context.workspaceId || !rule.workspaceIds.includes(context.workspaceId))
  ) {
    return false;
  }
  if (rule.internalTestersOnly && !context.internalTester) return false;
  if (rule.rolloutPercentage !== undefined) {
    const subject =
      rule.rolloutBy === "workspace" ? context.workspaceId : context.userId;
    if (!subject) return false;
    if (
      deterministicRolloutBucket(flagId, subject) >=
      Math.round(rule.rolloutPercentage * 100)
    ) {
      return false;
    }
  }
  return true;
}

function evaluateRow(
  row: FlagRow,
  context: FeatureFlagContext,
): { enabled: boolean; reason: string; requiredCapabilities: ClientCapability[] } {
  const requiredCapabilities = parseCapabilities(row.requiredCapabilities);
  if (row.expiresAt && row.expiresAt <= new Date()) {
    return {
      enabled: row.safeFallback,
      reason: "expired_safe_fallback",
      requiredCapabilities,
    };
  }
  if (!includesAll(context.capabilities, requiredCapabilities)) {
    return {
      enabled: row.safeFallback,
      reason: "missing_client_capability",
      requiredCapabilities,
    };
  }
  const rule = parseRules(row.rules).find((candidate) =>
    ruleMatches(row.id, candidate, context),
  );
  return {
    enabled: rule?.enabled ?? row.defaultValue,
    reason: rule ? "matching_rule" : "default",
    requiredCapabilities,
  };
}

async function rows(): Promise<FlagRow[]> {
  if (cached && cached.expiresAt > Date.now()) return cached.rows;
  const loaded = await prisma.featureFlag.findMany({ orderBy: { id: "asc" } });
  cached = { rows: loaded, expiresAt: Date.now() + CACHE_MS };
  return loaded;
}

export function invalidateFeatureFlagCache(): void {
  cached = null;
}

export async function isFeatureEnabled(
  id: string,
  context: FeatureFlagContext,
): Promise<boolean> {
  try {
    const row = (await rows()).find((candidate) => candidate.id === id);
    return row ? evaluateRow(row, context).enabled : safeFeatureFlagDefault(id);
  } catch {
    return safeFeatureFlagDefault(id);
  }
}

export async function getFeatureFlagSnapshot(
  context: FeatureFlagContext,
): Promise<FeatureFlagSnapshotDTO> {
  const now = new Date();
  try {
    const definitions = await rows();
    const evaluated = definitions.map((row) => [row, evaluateRow(row, context)] as const);
    const revision = definitions
      .map((row) => `${row.id}:${row.revision}`)
      .join("|");
    return {
      revision: createHash("sha256").update(revision).digest("hex").slice(0, 20),
      issuedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + SNAPSHOT_MS).toISOString(),
      flags: Object.fromEntries(evaluated.map(([row, value]) => [row.id, value.enabled])),
      reasons: Object.fromEntries(evaluated.map(([row, value]) => [row.id, value.reason])),
      requiredCapabilities: Object.fromEntries(
        evaluated
          .filter(([, value]) => value.requiredCapabilities.length > 0)
          .map(([row, value]) => [row.id, value.requiredCapabilities]),
      ),
    };
  } catch {
    return {
      revision: "safe-fallback",
      issuedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 30_000).toISOString(),
      flags: { ...safeDefaults },
      reasons: Object.fromEntries(
        Object.keys(safeDefaults).map((id) => [id, "service_unavailable_safe_fallback"]),
      ),
      requiredCapabilities: {},
    };
  }
}

function toDTO(row: FlagRow): FeatureFlagDefinitionDTO {
  return {
    id: row.id,
    description: row.description,
    owner: row.owner,
    defaultValue: row.defaultValue,
    safeFallback: row.safeFallback,
    scope: row.scope,
    rules: parseRules(row.rules),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    reviewAt: row.reviewAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listFeatureFlags(): Promise<FeatureFlagDefinitionDTO[]> {
  return (await rows()).map(toDTO);
}

export async function updateFeatureFlag(input: {
  id: string;
  actorId: string;
  description: string;
  owner: string;
  defaultValue: boolean;
  safeFallback: boolean;
  scope: string;
  rules: FeatureFlagRule[];
  requiredCapabilities: ClientCapability[];
  expiresAt?: Date | null;
  reviewAt?: Date | null;
  reason?: string;
}): Promise<FeatureFlagDefinitionDTO> {
  const current = await prisma.featureFlag.findUnique({ where: { id: input.id } });
  const after = {
    description: input.description,
    owner: input.owner,
    defaultValue: input.defaultValue,
    safeFallback: input.safeFallback,
    scope: input.scope,
    rules: input.rules,
    requiredCapabilities: input.requiredCapabilities,
    expiresAt: input.expiresAt ?? null,
    reviewAt: input.reviewAt ?? null,
  };
  const row = await prisma.$transaction(async (tx) => {
    const flag = await tx.featureFlag.upsert({
      where: { id: input.id },
      create: { id: input.id, ...after },
      update: { ...after, revision: { increment: 1 } },
    });
    await tx.featureFlagAudit.create({
      data: {
        flagId: flag.id,
        actorId: input.actorId,
        before: current ? JSON.parse(JSON.stringify(current)) : Prisma.JsonNull,
        after: JSON.parse(JSON.stringify(after)),
        reason: input.reason,
      },
    });
    return flag;
  });
  invalidateFeatureFlagCache();
  emitFeatureFlagsChanged({
    revision: row.revision,
    critical:
      current?.defaultValue !== row.defaultValue ||
      current?.safeFallback !== row.safeFallback,
  });
  return toDTO(row);
}

export async function listFeatureFlagAudit(flagId: string) {
  return prisma.featureFlagAudit.findMany({
    where: { flagId },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      flagId: true,
      actorId: true,
      before: true,
      after: true,
      reason: true,
      createdAt: true,
    },
  });
}
