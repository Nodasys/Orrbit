import assert from "node:assert/strict";
import { test } from "node:test";
import { parseStored, parseTokens } from "./session-vault-core.js";

test("session vault accepts only bounded, versioned credentials", () => {
  assert.deepEqual(
    parseStored({
      version: 2,
      instanceId: "instance-1",
      refreshToken: "refresh",
      sessionId: "session-1",
      user: { id: "user-1" },
    }),
    {
      version: 2,
      instanceId: "instance-1",
      refreshToken: "refresh",
      sessionId: "session-1",
      user: { id: "user-1" },
    },
  );
  assert.equal(parseStored({ version: 1, refreshToken: "plaintext" }), null);
  assert.throws(() => parseTokens({ accessToken: "a", refreshToken: "", sessionId: "s" }));
});
