import { createHash } from "node:crypto";

/**
 * A staged rollout, signed inside the update manifest: a version reaches a growing share of
 * installations over time. Each installation has a fixed place in line for each version, so
 * a computer that got the version keeps it, and the share only grows.
 */
export interface RolloutPlan {
  startedAt: string;
  stages: Array<{ afterHours: number; percent: number }>;
}

export type RolloutHoldReason = "staged" | "halted";

export interface RolloutHold {
  version: string;
  reason: RolloutHoldReason;
  /** Share of installations offered the version now (staged only). */
  percent: number | null;
}

export function parseRolloutPlan(value: unknown): RolloutPlan | null {
  if (!value || typeof value !== "object") return null;
  const plan = value as { startedAt?: unknown; stages?: unknown };
  if (typeof plan.startedAt !== "string" || !Number.isFinite(Date.parse(plan.startedAt))) {
    return null;
  }
  if (!Array.isArray(plan.stages) || plan.stages.length === 0 || plan.stages.length > 10) {
    return null;
  }
  const stages: RolloutPlan["stages"] = [];
  for (const stage of plan.stages) {
    const item = stage as { afterHours?: unknown; percent?: unknown };
    if (
      typeof item.afterHours !== "number" ||
      typeof item.percent !== "number" ||
      !Number.isFinite(item.afterHours) ||
      item.afterHours < 0 ||
      item.percent < 0 ||
      item.percent > 100
    ) {
      return null;
    }
    stages.push({ afterHours: item.afterHours, percent: item.percent });
  }
  stages.sort((a, b) => a.afterHours - b.afterHours);
  return { startedAt: plan.startedAt, stages };
}

/** Share offered at `now`; 100 when the manifest has no plan (older releases). */
export function rolloutPercent(plan: RolloutPlan | null, now: number): number {
  if (!plan) return 100;
  const elapsedHours = (now - Date.parse(plan.startedAt)) / 3_600_000;
  let percent = 0;
  for (const stage of plan.stages) {
    if (elapsedHours >= stage.afterHours) percent = Math.max(percent, stage.percent);
  }
  return percent;
}

/** 0–99, fixed for an installation and a version. */
export function rolloutBucket(installationId: string, version: string): number {
  const digest = createHash("sha256").update(`${installationId}:${version}`).digest();
  return digest.readUInt32BE(0) % 100;
}

export function rolloutHoldFor(input: {
  version: string;
  plan: RolloutPlan | null;
  installationId: string;
  haltedVersions: readonly string[];
  manual: boolean;
  now: number;
}): RolloutHold | null {
  if (input.haltedVersions.includes(input.version)) {
    return { version: input.version, reason: "halted", percent: null };
  }
  // Checking by hand skips the queue, never a halt.
  if (input.manual) return null;
  const percent = rolloutPercent(input.plan, input.now);
  if (percent >= 100) return null;
  if (rolloutBucket(input.installationId, input.version) < percent) return null;
  return { version: input.version, reason: "staged", percent };
}

/** Halted versions for a channel. Unreachable means none: a halt only ever holds back. */
export async function fetchHaltedVersions(
  baseUrl: string | null,
  channel: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  if (!baseUrl) return [];
  try {
    const response = await fetchImpl(`${baseUrl}/rollout?channel=${encodeURIComponent(channel)}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return [];
    const body = (await response.json()) as { haltedVersions?: unknown };
    return Array.isArray(body.haltedVersions)
      ? body.haltedVersions.filter((item): item is string => typeof item === "string").slice(0, 50)
      : [];
  } catch {
    return [];
  }
}
