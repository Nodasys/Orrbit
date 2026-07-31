import assert from "node:assert/strict";
import test from "node:test";
import {
  StartupTimeoutError,
  startupErrorCategory,
  withStartupTimeout,
} from "./startup-control.js";

test("startup stages are bounded and retain a safe diagnostic code", async () => {
  await assert.rejects(
    withStartupTimeout(new Promise(() => undefined), 5, "restoring_session"),
    (error) =>
      error instanceof StartupTimeoutError &&
      error.stage === "restoring_session" &&
      startupErrorCategory(error) === "STARTUP_STAGE_TIMEOUT",
  );
});

test("startup timeout clears when the operation completes", async () => {
  assert.equal(
    await withStartupTimeout(Promise.resolve("ready"), 100, "loading_configuration"),
    "ready",
  );
});
