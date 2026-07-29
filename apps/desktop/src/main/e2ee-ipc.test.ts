import assert from "node:assert/strict";
import test from "node:test";
import { isTrustedE2eeIpcContext } from "./e2ee-ipc-core.js";
import {
  E2eeProtocolAdapter,
  E2eeProtocolUnavailableError,
} from "./e2ee-protocol-adapter.js";

test("E2EE IPC rejects a wrong window, origin, or subframe", () => {
  const valid = {
    senderWindowId: 1,
    expectedWindowId: 1,
    senderUrl: "https://desktop.orrbit.test/app",
    expectedUrl: "https://desktop.orrbit.test/",
    isMainFrame: true,
  };
  assert.equal(isTrustedE2eeIpcContext(valid), true);
  assert.equal(
    isTrustedE2eeIpcContext({ ...valid, senderWindowId: 2 }),
    false,
  );
  assert.equal(
    isTrustedE2eeIpcContext({
      ...valid,
      senderUrl: "https://attacker.invalid/",
    }),
    false,
  );
  assert.equal(
    isTrustedE2eeIpcContext({ ...valid, isMainFrame: false }),
    false,
  );
});

test("trusted adapter exposes no primitive or private-state operation", () => {
  const names = Object.getOwnPropertyNames(E2eeProtocolAdapter.prototype);
  assert.equal(
    names.some((name) => /^(encrypt|decrypt|exportPrivateKey)$/i.test(name)),
    false,
  );
  assert.throws(
    () => new E2eeProtocolAdapter().initializeCryptographicDevice(),
    E2eeProtocolUnavailableError,
  );
});
