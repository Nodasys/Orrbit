import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  atomicReplaceFile,
  commitE2eeOutbound,
  emptyE2eeFoundationState,
  initializeE2eeDevice,
  validateE2eeFoundationState,
} from "./e2ee-state-core.js";

const accountA = "11111111-1111-4111-8111-111111111111";
const accountB = "22222222-2222-4222-8222-222222222222";
const deviceA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const deviceB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

test("state and opaque outbox advance atomically and idempotently", () => {
  let state = initializeE2eeDevice(emptyE2eeFoundationState(), {
    accountId: accountA,
    deviceId: deviceA,
    deviceDirectoryVersion: "7",
  });
  state = initializeE2eeDevice(state, {
    accountId: accountB,
    deviceId: deviceB,
    deviceDirectoryVersion: "2",
  });
  const committed = commitE2eeOutbound(state, {
    accountId: accountA,
    deviceId: deviceA,
    expectedRevision: 0,
    idempotencyKey: "message-1",
    opaqueEnvelopeBase64: "b3BhcXVl",
    deviceDirectoryVersion: "7",
    committedAt: "2026-07-29T00:00:00.000Z",
  });
  assert.equal(committed.accounts[accountA]![deviceA]!.revision, 1);
  assert.equal(committed.accounts[accountA]![deviceA]!.outbox.length, 1);
  assert.equal(committed.accounts[accountB]![deviceB]!.revision, 0);
  assert.equal(
    commitE2eeOutbound(committed, {
      accountId: accountA,
      deviceId: deviceA,
      expectedRevision: 0,
      idempotencyKey: "message-1",
      opaqueEnvelopeBase64: "b3BhcXVl",
      deviceDirectoryVersion: "7",
    }),
    committed,
  );
  assert.throws(() =>
    commitE2eeOutbound(committed, {
      accountId: accountA,
      deviceId: deviceA,
      expectedRevision: 0,
      idempotencyKey: "message-2",
      opaqueEnvelopeBase64: "b3BhcXVl",
      deviceDirectoryVersion: "7",
    }),
  );
  assert.throws(() => validateE2eeFoundationState({ version: 1, accounts: [] }));
});

test("a crash before replace preserves the old file; a committed outbox survives", async () => {
  const root = await mkdtemp(join(tmpdir(), "orrbit-e2ee-state-"));
  const path = join(root, "state.bin");
  try {
    await writeFile(path, "old");
    await assert.rejects(
      atomicReplaceFile(path, Buffer.from("new"), () => {
        throw new Error("simulated crash before commit");
      }),
    );
    assert.equal(await readFile(path, "utf8"), "old");

    await atomicReplaceFile(path, Buffer.from("committed-with-outbox"));
    // Simulates process loss after commit but before network acknowledgement.
    assert.equal(await readFile(path, "utf8"), "committed-with-outbox");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
