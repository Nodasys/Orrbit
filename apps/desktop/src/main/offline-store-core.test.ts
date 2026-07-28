import assert from "node:assert/strict";
import { test } from "node:test";
import {
  OFFLINE_CACHE_LIMIT,
  emptyOfflineStore,
  recoverOfflineStore,
  clearOfflineAccount,
  validateDraft,
  validateOutbox,
} from "./offline-store-core.js";

const accountId =
  "http%3A%2F%2Flocalhost%3A4000%2Fapi|11111111-1111-4111-8111-111111111111";
const targetId = "22222222-2222-4222-8222-222222222222";
const now = "2026-07-27T12:00:00.000Z";

test("recovers valid per-account drafts/outbox while isolating corrupt records", () => {
  const state = emptyOfflineStore();
  state.accounts[accountId] = {
    drafts: [
      {
        key: `dm:${targetId}`,
        accountId,
        kind: "dm",
        targetId,
        content: "survives restart",
        attachmentPlaceholders: [
          { id: "local-1", name: "plan.pdf", size: 42, type: "application/pdf" },
        ],
        updatedAt: now,
      },
      { broken: true } as never,
    ],
    outbox: [
      {
        accountId,
        clientMessageId: "temp-33333333-3333-4333-8333-333333333333",
        kind: "dm",
        targetId,
        payload: { content: "queued" },
        state: "queued",
        retryCount: 0,
        nextRetryAt: null,
        lastErrorCode: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
    cache: [],
    attachments: [],
  };
  const recovered = recoverOfflineStore(state).accounts[accountId]!;
  assert.equal(recovered.drafts.length, 1);
  assert.equal(recovered.drafts[0]?.attachmentPlaceholders?.[0]?.name, "plan.pdf");
  assert.equal(recovered.outbox[0]?.payload.content, "queued");
});

test("rejects oversized or cross-boundary records and bounds caches", () => {
  assert.throws(() =>
    validateDraft({
      key: "bad",
      accountId,
      kind: "dm",
      targetId: "../file",
      content: "x",
      updatedAt: now,
    }),
  );
  assert.throws(() =>
    validateOutbox({
      accountId,
      clientMessageId: "not-stable",
      kind: "dm",
      targetId,
      payload: { content: "x" },
      state: "queued",
      retryCount: 0,
      nextRetryAt: null,
      lastErrorCode: null,
      createdAt: now,
      updatedAt: now,
    }),
  );
  assert.equal(OFFLINE_CACHE_LIMIT, 80);
});

test("clearing one account preserves every other encrypted account partition", () => {
  const otherAccountId =
    "http%3A%2F%2Flocalhost%3A4000%2Fapi|44444444-4444-4444-8444-444444444444";
  const state = emptyOfflineStore();
  state.accounts[accountId] = { drafts: [], outbox: [], cache: [], attachments: [] };
  state.accounts[otherAccountId] = {
    drafts: [],
    outbox: [],
    cache: [],
    attachments: [],
  };
  const cleared = clearOfflineAccount(state, accountId);
  assert.equal(cleared.accounts[accountId], undefined);
  assert.ok(cleared.accounts[otherAccountId]);
  assert.ok(state.accounts[accountId], "pure cleanup does not mutate the source snapshot");
});
