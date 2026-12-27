import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  fetchHaltedVersions,
  parseRolloutPlan,
  rolloutBucket,
  rolloutHoldFor,
  rolloutPercent,
} from "./desktop-updates-rollout.js";

const start = Date.parse("2026-12-27T12:00:00Z");
const plan = parseRolloutPlan({
  startedAt: "2026-12-27T12:00:00Z",
  stages: [
    { afterHours: 24, percent: 50 },
    { afterHours: 0, percent: 10 },
    { afterHours: 72, percent: 100 },
  ],
});

test("the offered share grows with time and defaults to everyone", () => {
  assert.ok(plan);
  assert.equal(rolloutPercent(plan, start - 1000), 0);
  assert.equal(rolloutPercent(plan, start), 10);
  assert.equal(rolloutPercent(plan, start + 25 * 3_600_000), 50);
  assert.equal(rolloutPercent(plan, start + 80 * 3_600_000), 100);
  assert.equal(rolloutPercent(null, start), 100);
  assert.equal(parseRolloutPlan({ startedAt: "nope", stages: [] }), null);
  assert.equal(
    parseRolloutPlan({
      startedAt: "2026-12-27T12:00:00Z",
      stages: [{ afterHours: 0, percent: 150 }],
    }),
    null,
  );
});

test("buckets are stable per installation and spread evenly", () => {
  const id = randomUUID();
  assert.equal(rolloutBucket(id, "0.4.4"), rolloutBucket(id, "0.4.4"));
  const counts = Array.from({ length: 10 }, () => 0);
  for (let index = 0; index < 5000; index += 1) {
    const slot = Math.floor(rolloutBucket(randomUUID(), "0.4.4") / 10);
    counts[slot] = (counts[slot] ?? 0) + 1;
  }
  for (const count of counts) assert.ok(count > 350 && count < 650, String(counts));
});

test("staged installations wait, a manual check skips the queue, a halt stops everyone", () => {
  const ids = Array.from({ length: 400 }, () => randomUUID());
  const held = ids.filter((installationId) =>
    rolloutHoldFor({
      version: "0.4.4",
      plan,
      installationId,
      haltedVersions: [],
      manual: false,
      now: start + 3_600_000,
    }),
  );
  assert.ok(held.length > 300 && held.length < 400, String(held.length));
  const one = held[0] ?? ids[0] ?? "";
  assert.equal(
    rolloutHoldFor({
      version: "0.4.4",
      plan,
      installationId: one,
      haltedVersions: [],
      manual: true,
      now: start,
    }),
    null,
  );
  assert.deepEqual(
    rolloutHoldFor({
      version: "0.4.4",
      plan: null,
      installationId: one,
      haltedVersions: ["0.4.4"],
      manual: true,
      now: start,
    }),
    { version: "0.4.4", reason: "halted", percent: null },
  );
  assert.equal(
    rolloutHoldFor({
      version: "0.4.4",
      plan,
      installationId: one,
      haltedVersions: [],
      manual: false,
      now: start + 100 * 3_600_000,
    }),
    null,
  );
});

test("an unreachable rollout service holds nothing back", async () => {
  const failing = (async () => {
    throw new Error("offline");
  }) as unknown as typeof fetch;
  assert.deepEqual(
    await fetchHaltedVersions("https://example.invalid/api/desktop-health", "stable", failing),
    [],
  );
  const ok = (async () =>
    new Response(JSON.stringify({ haltedVersions: ["0.4.4", 3] }), {
      status: 200,
    })) as unknown as typeof fetch;
  assert.deepEqual(await fetchHaltedVersions("https://x/api/desktop-health", "stable", ok), [
    "0.4.4",
  ]);
  assert.deepEqual(await fetchHaltedVersions(null, "stable", ok), []);
});
