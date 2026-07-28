import assert from "node:assert/strict";
import { test } from "node:test";
import { CLIENT_CAPABILITIES } from "@orrbit/shared";
import {
  assertClientCapability,
  clientDescriptorFromHeaders,
} from "./compatibility.service.js";

test("normalizes a bounded client descriptor and rejects missing reported capabilities", () => {
  const descriptor = clientDescriptorFromHeaders({
    "x-client-version": "1.2.3",
    "x-client-platform": "desktop",
    "x-client-channel": "beta",
    "x-api-contract-version": "1",
    "x-local-data-schema-version": "1",
    "x-client-capabilities": [
      `${CLIENT_CAPABILITIES.THREADS},${CLIENT_CAPABILITIES.THREADS},unknown`,
    ],
  });
  assert.deepEqual(descriptor.capabilities, [CLIENT_CAPABILITIES.THREADS]);
  assert.equal(descriptor.channel, "beta");
  assert.throws(
    () =>
      assertClientCapability(
        { "x-client-version": "1.2.3", "x-client-capabilities": "" },
        CLIENT_CAPABILITIES.THREADS,
      ),
    /capability required/i,
  );
  assert.doesNotThrow(() =>
    assertClientCapability({}, CLIENT_CAPABILITIES.THREADS),
  );
});
