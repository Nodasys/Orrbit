import assert from "node:assert/strict";
import { test } from "node:test";
import type { OfflineOutboxRecord } from "../../../preload/bridge-types.js";
import { isPermanentOutboxError, nextOutboxBatch } from "./outbox-core.js";

const record = (
  id: number,
  targetId: string,
  state: OfflineOutboxRecord["state"] = "queued",
): OfflineOutboxRecord => ({
  accountId:
    "http%3A%2F%2Flocalhost%3A4000%2Fapi|11111111-1111-4111-8111-111111111111",
  clientMessageId: `temp-00000000-0000-4000-8000-${String(id).padStart(12, "0")}`,
  kind: "dm",
  targetId,
  payload: { content: String(id) },
  state,
  retryCount: 0,
  nextRetryAt: null,
  lastErrorCode: null,
  createdAt: new Date(id * 1_000).toISOString(),
  updatedAt: new Date(id * 1_000).toISOString(),
});

test("preserves per-conversation order while allowing bounded unrelated concurrency", () => {
  const a = "22222222-2222-4222-8222-222222222222";
  const b = "33333333-3333-4333-8333-333333333333";
  const c = "44444444-4444-4444-8444-444444444444";
  const batch = nextOutboxBatch([record(2, a), record(1, a), record(3, b), record(4, c)]);
  assert.deepEqual(batch.map((item) => item.payload.content), ["1", "3", "4"]);
});

test("a delayed or failed message blocks later messages in the same conversation", () => {
  const a = "22222222-2222-4222-8222-222222222222";
  const b = "33333333-3333-4333-8333-333333333333";
  const delayed = record(1, a);
  delayed.nextRetryAt = new Date(Date.now() + 60_000).toISOString();
  const unrelated = record(3, b);

  assert.deepEqual(
    nextOutboxBatch([delayed, record(2, a), unrelated]).map(
      (item) => item.payload.content,
    ),
    ["3"],
  );

  delayed.state = "failed";
  delayed.nextRetryAt = null;
  assert.deepEqual(nextOutboxBatch([delayed, record(2, a)]), []);
});

test("permanent validation failures stop while network/server failures remain retryable", () => {
  assert.equal(isPermanentOutboxError({ status: 403, code: "FORBIDDEN" }), true);
  assert.equal(isPermanentOutboxError({ status: 503, code: "UNAVAILABLE" }), false);
  assert.equal(isPermanentOutboxError({ status: 503, code: "MAINTENANCE_MODE" }), false);
  assert.equal(isPermanentOutboxError(new TypeError("network")), false);
});
