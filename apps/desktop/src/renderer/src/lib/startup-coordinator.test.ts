import assert from "node:assert/strict";
import { test } from "node:test";
import { StartupCancelledError, StartupCoordinator } from "./startup-coordinator.js";
import { StartupTimeoutError } from "./startup-control.js";

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

test("deduplicates the same startup and cancels a replaced attempt", async () => {
  const coordinator = new StartupCoordinator();
  const firstGate = deferred<void>();
  let starts = 0;
  const first = coordinator.start("instance:account", async () => {
    starts += 1;
    await firstGate.promise;
  });
  const duplicate = coordinator.start("instance:account", async () => {
    starts += 1;
  });
  assert.equal(first, duplicate);
  assert.equal(starts, 0);
  await Promise.resolve();
  assert.equal(starts, 1);

  let replacementReady = false;
  const replacement = coordinator.start(
    "instance:account",
    async () => {
      replacementReady = true;
    },
    true,
  );
  firstGate.resolve();
  await Promise.all([first, replacement]);
  assert.equal(replacementReady, true);
});

test("a stale timeout cannot overwrite a successful retry", async () => {
  const events: string[] = [];
  const coordinator = new StartupCoordinator((event) =>
    events.push(`${event.attemptId}:${event.outcome}`),
  );
  const hanging = coordinator.start("instance", (attempt) =>
    attempt.operation(
      {
        callSite: "test.hanging",
        stage: "checking_instance",
        transport: "http",
        endpointCategory: "instance_bootstrap",
        timeoutMs: 20,
      },
      () => new Promise(() => undefined),
    ),
  );
  await Promise.resolve();
  let ready = false;
  await coordinator.start(
    "instance",
    async () => {
      ready = true;
    },
    true,
  );
  await assert.rejects(hanging, StartupCancelledError);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(ready, true);
  assert.equal(events.includes("1:timed_out"), false);
  assert.equal(events.filter((event) => event === "1:cancelled").length, 1);
});

test("a timed-out operation is cleaned up before exactly one retry", async () => {
  const coordinator = new StartupCoordinator();
  let starts = 0;
  await assert.rejects(
    coordinator.start("instance", (attempt) => {
      starts += 1;
      return attempt.operation(
        {
          callSite: "test.timeout",
          stage: "checking_instance",
          transport: "http",
          endpointCategory: "instance_bootstrap",
          timeoutMs: 5,
        },
        () => new Promise(() => undefined),
      );
    }),
    StartupTimeoutError,
  );
  await coordinator.start(
    "instance",
    async () => {
      starts += 1;
    },
    true,
  );
  assert.equal(starts, 2);
});
