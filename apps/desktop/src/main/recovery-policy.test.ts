import assert from "node:assert/strict";
import { test } from "node:test";
import { recoveryForLaunch, rendererRecoveryAction } from "./recovery-policy.js";

test("unclean launches enter safe mode after three failures", () => {
  assert.deepEqual(
    recoveryForLaunch({
      previousCleanExit: false,
      startupFailures: 2,
      safeModeRequested: false,
    }),
    { startupFailures: 3, safeMode: true },
  );
  assert.equal(rendererRecoveryAction(2, false), "reload");
  assert.equal(rendererRecoveryAction(3, false), "safe-relaunch");
});
