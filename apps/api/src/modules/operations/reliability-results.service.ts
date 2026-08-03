import { readdir, readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { env } from "../../config/env.js";
import { NotFoundError } from "../../lib/errors.js";

const resultsRoot = resolve(
  env.RELIABILITY_RESULTS_DIR ?? resolve(process.cwd(), "../../data/reliability/results"),
);
const RUN_ID = /^[a-zA-Z0-9._-]{8,160}$/;
const MAX_RESULT_BYTES = 3_000_000;

interface StoredRun {
  runId: string;
  build: string;
  commit: string;
  environment: string;
  category: string;
  status: "passed" | "failed";
  startedAt: string;
  completedAt: string;
  durationMs: number;
  scenarios: Array<{
    name: string;
    category: string;
    status: "passed" | "failed" | "skipped";
    durationMs: number;
    metrics?: Record<string, number | string | null>;
  }>;
  regressions: Array<{ metric: string; baseline: number; budget: number; actual: number }>;
  sanitizedLog: string[];
}

async function readRun(runId: string): Promise<StoredRun | null> {
  if (!RUN_ID.test(runId)) return null;
  const path = resolve(resultsRoot, `${runId}.json`);
  try {
    if ((await stat(path)).size > MAX_RESULT_BYTES) return null;
    const value = JSON.parse(await readFile(path, "utf8")) as StoredRun;
    return value?.runId === runId && Array.isArray(value.scenarios) ? value : null;
  } catch {
    return null;
  }
}

export async function listReliabilityResults(limit = 20) {
  const names = (await readdir(resultsRoot).catch(() => []))
    .filter((name) => name.endsWith(".json") && RUN_ID.test(name.slice(0, -5)))
    .sort()
    .reverse()
    .slice(0, Math.min(50, Math.max(1, limit)));
  const runs = (await Promise.all(names.map((name) => readRun(name.slice(0, -5))))).filter(
    (run): run is StoredRun => Boolean(run),
  );
  return runs.map(({ sanitizedLog, scenarios, ...run }) => ({
    ...run,
    scenarios,
    logAvailable: sanitizedLog.length > 0,
  }));
}

export async function getReliabilityResult(runId: string) {
  const run = await readRun(runId);
  if (!run) throw new NotFoundError("Reliability result not found");
  return run;
}
