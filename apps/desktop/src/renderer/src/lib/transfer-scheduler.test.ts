import assert from "node:assert/strict";
import test from "node:test";
import {
  scheduleTransfer,
  setTransferConcurrency,
  transferRank,
} from "./transfer-scheduler.js";

test("transfer scheduler respects concurrency", async () => {
  setTransferConcurrency(1);
  let active = 0;
  let maximum = 0;
  const run = () =>
    scheduleTransfer("user", async () => {
      active += 1;
      maximum = Math.max(maximum, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
    });
  await Promise.all([run(), run(), run()]);
  assert.equal(maximum, 1);
  setTransferConcurrency(3);
});

test("aging eventually prevents background starvation", () => {
  assert.ok(transferRank("background", 1_800_000) >= transferRank("message", 0));
});
