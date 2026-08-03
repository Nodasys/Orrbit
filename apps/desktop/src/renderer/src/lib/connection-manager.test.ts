import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { computeBackoffDelayMs } from "./connection-backoff.js";
import { canSendMessages } from "./connection-send-policy.js";

describe("canSendMessages", () => {
  test("allows sending when fully connected", () => {
    assert.equal(canSendMessages("connected", true), true);
  });

  test("allows sending in degraded mode when API is reachable", () => {
    assert.equal(canSendMessages("degraded", true), true);
  });

  test("allows HTTP fallback while reconnecting if API is reachable", () => {
    assert.equal(canSendMessages("reconnecting", true), true);
    assert.equal(canSendMessages("disconnected", true), true);
    assert.equal(canSendMessages("failed", true), true);
  });

  test("blocks sending when API is unreachable", () => {
    assert.equal(canSendMessages("reconnecting", false), false);
    assert.equal(canSendMessages("connected", false), false);
  });

  test("blocks sending during initialization and synchronization", () => {
    assert.equal(canSendMessages("initializing", true), false);
    assert.equal(canSendMessages("synchronizing", true), false);
    assert.equal(canSendMessages("authenticating", true), false);
  });
});

describe("connection backoff", () => {
  test("uses bounded exponential delays with jitter", () => {
    assert.equal(
      computeBackoffDelayMs(1, () => 0),
      1_000,
    );
    assert.equal(
      computeBackoffDelayMs(2, () => 0),
      2_000,
    );
    assert.equal(
      computeBackoffDelayMs(3, () => 0),
      4_000,
    );
    assert.equal(
      computeBackoffDelayMs(4, () => 0),
      8_000,
    );
    assert.equal(
      computeBackoffDelayMs(5, () => 0),
      15_000,
    );
    assert.equal(
      computeBackoffDelayMs(6, () => 0),
      30_000,
    );
    assert.equal(
      computeBackoffDelayMs(99, () => 0),
      30_000,
    );
    assert.ok(computeBackoffDelayMs(1, () => 0) >= 1_000);
    assert.ok(computeBackoffDelayMs(1, () => 0.999) <= 1_399);
  });
});
