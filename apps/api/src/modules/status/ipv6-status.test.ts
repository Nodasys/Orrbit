import assert from "node:assert/strict";
import { test } from "node:test";
import { readIpv6Status, summarizeIpv6Log } from "./ipv6-status.js";

const now = Date.UTC(2026, 11, 16, 12);
const line = (minutesAgo: number, result: number) => `${now / 1000 - minutesAgo * 60} ${result}\n`;

test("summarizes the last day and keeps the last failure", () => {
  const log = line(2000, 0) + line(3, 1) + line(2, 0) + line(1, 2) + line(0, 1);
  assert.deepEqual(summarizeIpv6Log(log, now), {
    status: "operational",
    checkedAt: new Date(now).toISOString(),
    availabilityPercent: 75,
    recoveries: 1,
    lastFailureAt: new Date(now - 2 * 60_000).toISOString(),
  });
});

test("reports an outage, and a check that stopped running", () => {
  assert.equal(summarizeIpv6Log(line(1, 1) + line(0, 0), now)?.status, "unavailable");
  assert.equal(summarizeIpv6Log(line(30, 1), now)?.status, "unknown");
});

test("never rounds a failure up to 100 %", () => {
  const log =
    line(1440 - 1, 0) + Array.from({ length: 1400 }, (_, i) => line(1400 - i, 1)).join("");
  assert.equal(summarizeIpv6Log(log, now)?.availabilityPercent, 99.9);
});

test("ignores damaged lines and a missing file", async () => {
  assert.equal(summarizeIpv6Log("hello\n12 1\n", now), null);
  assert.equal(await readIpv6Status(undefined), null);
  assert.equal(await readIpv6Status("/does/not/exist"), null);
});
