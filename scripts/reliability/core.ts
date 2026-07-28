import { spawn } from "node:child_process";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";

export const RELIABILITY_ENVIRONMENTS = [
  "local",
  "integration",
  "load",
  "failure",
  "staging",
] as const;

export type ReliabilityEnvironment = (typeof RELIABILITY_ENVIRONMENTS)[number];
export type ScenarioStatus = "passed" | "failed" | "skipped";

export interface ScenarioResult {
  name: string;
  category: string;
  status: ScenarioStatus;
  durationMs: number;
  expected: string;
  actual: string;
  metrics?: Record<string, number | string | null>;
  error?: string;
  artifacts?: string[];
}

export interface ReliabilityRun {
  runId: string;
  build: string;
  commit: string;
  environment: ReliabilityEnvironment;
  category: string;
  status: Exclude<ScenarioStatus, "skipped">;
  seed: number;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  targetHost: string;
  timeline: Array<{ at: string; event: string }>;
  scenarios: ScenarioResult[];
  regressions: Array<{
    metric: string;
    baseline: number;
    budget: number;
    actual: number;
  }>;
  sanitizedLog: string[];
}

export interface SafetyConfig {
  environment: string | undefined;
  targetUrl: string | undefined;
  allowedHosts: string | undefined;
  armed: string | undefined;
  destructive?: boolean;
}

const SENSITIVE_KEY = /authorization|cookie|password|passphrase|secret|token|credential/i;
const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;

export function redact(value: unknown, key = ""): unknown {
  if (SENSITIVE_KEY.test(key)) return "[REDACTED]";
  if (typeof value === "string") {
    return value
      .replace(BEARER, "Bearer [REDACTED]")
      .replace(JWT, "[REDACTED_JWT]")
      .replace(EMAIL, "[REDACTED_EMAIL]");
  }
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, child]) => [childKey, redact(child, childKey)]),
    );
  }
  return value;
}

function parseEnvironment(raw: string | undefined): ReliabilityEnvironment {
  if (!raw || !RELIABILITY_ENVIRONMENTS.includes(raw as ReliabilityEnvironment)) {
    throw new Error(
      `ORRBIT_RELIABILITY_ENV must be one of: ${RELIABILITY_ENVIRONMENTS.join(", ")}`,
    );
  }
  return raw as ReliabilityEnvironment;
}

export function assertSafeTarget(config: SafetyConfig): {
  environment: ReliabilityEnvironment;
  target: URL;
} {
  if (config.armed !== "I_UNDERSTAND_THIS_CREATES_TEST_TRAFFIC") {
    throw new Error("Reliability runner is not armed; set ORRBIT_RELIABILITY_ARMED exactly");
  }
  const environment = parseEnvironment(config.environment);
  if (!config.targetUrl) throw new Error("ORRBIT_RELIABILITY_TARGET_URL is required");
  const target = new URL(config.targetUrl);
  if (!["http:", "https:"].includes(target.protocol) || target.username || target.password) {
    throw new Error("Reliability target must be an HTTP(S) URL without credentials");
  }
  const allowed = new Set(
    (config.allowedHosts ?? "")
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean),
  );
  if (allowed.size === 0 || !allowed.has(target.host.toLowerCase())) {
    throw new Error(`Target host "${target.host}" is not explicitly allowlisted`);
  }
  if (/prod(uction)?/i.test(`${environment} ${target.hostname} ${target.pathname}`)) {
    throw new Error("Production-like targets are forbidden by the reliability runner");
  }
  if (config.destructive) {
    const loopback = ["localhost", "127.0.0.1", "::1"].includes(target.hostname);
    if (!loopback || !["local", "failure"].includes(environment)) {
      throw new Error("Failure injection is limited to loopback local/failure environments");
    }
  }
  return { environment, target };
}

export function percentile(values: number[], fraction: number): number {
  if (values.length === 0) return 0;
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.min(ordered.length - 1, Math.ceil(ordered.length * fraction) - 1)]!;
}

export function compareBudget(
  metric: string,
  actual: number,
  baseline: number | undefined,
  multiplier = 1.5,
) {
  if (baseline === undefined) return null;
  const budget = Math.max(baseline + 1, Math.ceil(baseline * multiplier));
  return actual > budget ? { metric, baseline, budget, actual } : null;
}

export async function runCommand(input: {
  command: string;
  args?: string[];
  cwd: string;
  timeoutMs: number;
  signal?: AbortSignal;
  env?: NodeJS.ProcessEnv;
}): Promise<{ exitCode: number; durationMs: number; log: string[]; timedOut: boolean }> {
  const started = performance.now();
  const npmCli =
    input.command === "npm" && process.platform === "win32"
      ? process.env.npm_execpath
      : undefined;
  const executable = npmCli ? process.execPath : input.command;
  const commandArgs = npmCli ? [npmCli, ...(input.args ?? [])] : (input.args ?? []);
  return new Promise((resolveRun) => {
    const child = spawn(executable, commandArgs, {
      cwd: input.cwd,
      env: { ...process.env, ...input.env },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const output: string[] = [];
    const append = (chunk: Buffer) => {
      output.push(...chunk.toString().split(/\r?\n/).filter(Boolean));
      if (output.length > 200) output.splice(0, output.length - 200);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    let timedOut = false;
    const stop = () => {
      timedOut = true;
      child.kill();
    };
    const timer = setTimeout(stop, input.timeoutMs);
    input.signal?.addEventListener("abort", stop, { once: true });
    child.once("error", (error) => {
      clearTimeout(timer);
      output.push(error.message);
      resolveRun({
        exitCode: -1,
        durationMs: Math.round(performance.now() - started),
        log: redact(output) as string[],
        timedOut,
      });
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolveRun({
        exitCode: code ?? -1,
        durationMs: Math.round(performance.now() - started),
        log: redact(output) as string[],
        timedOut,
      });
    });
  });
}

export function resultsDirectory(cwd: string): string {
  return resolve(
    process.env.ORRBIT_RELIABILITY_RESULTS_DIR ?? resolve(cwd, "data/reliability/results"),
  );
}

export async function persistRun(cwd: string, run: ReliabilityRun): Promise<string> {
  const directory = resultsDirectory(cwd);
  await mkdir(directory, { recursive: true });
  const safe = redact(run) as ReliabilityRun;
  const destination = resolve(directory, `${run.runId}.json`);
  const temporary = `${destination}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(safe, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  await rename(temporary, destination);
  return destination;
}

export async function readRecentRuns(directory: string, limit = 20): Promise<ReliabilityRun[]> {
  const entries = (await readdir(directory, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isFile() && /^[a-zA-Z0-9._-]+\.json$/.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .reverse()
    .slice(0, Math.min(100, Math.max(1, limit)));
  const runs: ReliabilityRun[] = [];
  for (const entry of entries) {
    try {
      const parsed = JSON.parse(await readFile(resolve(directory, basename(entry)), "utf8"));
      if (
        parsed &&
        typeof parsed.runId === "string" &&
        typeof parsed.environment === "string" &&
        Array.isArray(parsed.scenarios)
      ) {
        runs.push(redact(parsed) as ReliabilityRun);
      }
    } catch {
      // A partial/corrupt result is ignored; writers use atomic rename.
    }
  }
  return runs;
}
