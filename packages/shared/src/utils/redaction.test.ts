import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { redactSensitive, redactText } from "./redaction.js";

describe("security redaction", () => {
  test("removes credentials from nested values and URLs", () => {
    const result = redactSensitive({
      authorization: "Bearer abc",
      nested: { refreshToken: "raw-refresh", url: "orrbit://login?token=secret&ok=1" },
    });
    assert.doesNotMatch(JSON.stringify(result), /raw-refresh|secret/);
    assert.doesNotMatch(redactText("Authorization: Bearer abc.def.ghi"), /abc\.def\.ghi/);
    assert.equal(
      redactText("/api/invites/InviteSecret_2026/accept"),
      "/api/invites/[REDACTED]/accept",
    );
  });
});
