import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  assertSafeTarget,
  compareBudget,
  persistRun,
  percentile,
  readRecentRuns,
  redact,
  runCommand,
  type ReliabilityRun,
} from "./core.js";

const safe = {
  environment: "load",
  targetUrl: "http://127.0.0.1:4400",
  allowedHosts: "127.0.0.1:4400",
  armed: "I_UNDERSTAND_THIS_CREATES_TEST_TRAFFIC",
};

test("production and non-allowlisted targets cannot be selected", () => {
  assert.equal(assertSafeTarget(safe).environment, "load");
  assert.throws(() => assertSafeTarget({ ...safe, environment: "production" }), /must be one/);
  assert.throws(
    () => assertSafeTarget({ ...safe, targetUrl: "https://production.example.com" }),
    /allowlisted/,
  );
  assert.throws(
    () =>
      assertSafeTarget({
        ...safe,
        environment: "staging",
        targetUrl: "https://production.example.com",
        allowedHosts: "production.example.com",
      }),
    /Production-like/,
  );
  assert.throws(
    () =>
      assertSafeTarget({
        ...safe,
        destructive: true,
        environment: "failure",
        targetUrl: "http://failure.example.test",
        allowedHosts: "failure.example.test",
      }),
    /limited to loopback/,
  );
});

test("failure reports redact secrets, tokens, and user email addresses", () => {
  const value = redact({
    password: "secret",
    authorization: "Bearer abc.def.ghi",
    message: "Contact person@example.com with Bearer opaque-token",
  }) as Record<string, string>;
  assert.equal(value.password, "[REDACTED]");
  assert.equal(value.authorization, "[REDACTED]");
  assert.doesNotMatch(value.message, /example|opaque-token/);
});

test("percentiles and measured regression budgets are deterministic", () => {
  assert.equal(percentile([4, 1, 3, 2], 0.5), 2);
  assert.equal(percentile([4, 1, 3, 2], 0.95), 4);
  assert.equal(compareBudget("latency", 149, 100), null);
  assert.deepEqual(compareBudget("latency", 151, 100), {
    metric: "latency",
    baseline: 100,
    budget: 150,
    actual: 151,
  });
});

test("commands time out and are cancelled", async () => {
  const result = await runCommand({
    command: process.execPath,
    args: ["-e", "setTimeout(() => {}, 10000)"],
    cwd: process.cwd(),
    timeoutMs: 50,
  });
  assert.equal(result.timedOut, true);
  assert.notEqual(result.exitCode, 0);
});

test("results persist atomically and corrupt partial results are ignored", async () => {
  const directory = await mkdtemp(join(tmpdir(), "orrbit-reliability-results-"));
  const previous = process.env.ORRBIT_RELIABILITY_RESULTS_DIR;
  process.env.ORRBIT_RELIABILITY_RESULTS_DIR = directory;
  const run: ReliabilityRun = {
    runId: "2026-07-28-test",
    build: "test",
    commit: "abc",
    environment: "integration",
    category: "self-test",
    status: "passed",
    seed: 1,
    startedAt: new Date(0).toISOString(),
    completedAt: new Date(1).toISOString(),
    durationMs: 1,
    targetHost: "localhost",
    timeline: [],
    scenarios: [],
    regressions: [],
    sanitizedLog: ["user@example.com Bearer unsafe"],
  };
  try {
    const path = await persistRun(process.cwd(), run);
    await writeFile(resolve(directory, "corrupt.json"), "{", "utf8");
    assert.doesNotMatch(await readFile(path, "utf8"), /example|unsafe/);
    assert.equal((await readRecentRuns(directory)).length, 1);
  } finally {
    if (previous === undefined) delete process.env.ORRBIT_RELIABILITY_RESULTS_DIR;
    else process.env.ORRBIT_RELIABILITY_RESULTS_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

test("critical desktop controls retain accessible names and live status", async () => {
  const [composer, palette, announcer] = await Promise.all([
    readFile(
      resolve("apps/desktop/src/renderer/src/components/dm/DmComposer.tsx"),
      "utf8",
    ),
    readFile(
      resolve("apps/desktop/src/renderer/src/commands/CommandPalette.tsx"),
      "utf8",
    ),
    readFile(
      resolve("apps/desktop/src/renderer/src/components/AccessibilityAnnouncer.tsx"),
      "utf8",
    ),
  ]);
  assert.match(composer, /aria-label=.*messageInput/);
  assert.match(composer, /aria-label=.*common\.send/);
  assert.match(palette, /aria-modal="true"/);
  assert.match(palette, /role="listbox"/);
  assert.match(announcer, /aria-live="polite"/);
  assert.match(announcer, /aria-live="assertive"/);
});
