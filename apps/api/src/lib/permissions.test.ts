import assert from "node:assert/strict";
import { test } from "node:test";
import { resolvePermissionDocuments } from "./permission-resolution.js";

test("permission precedence is owner, member override, custom role, base role", () => {
  assert.equal(
    resolvePermissionDocuments("owner", {}, { "send.messages": false }, "send.messages"),
    true,
  );
  assert.equal(
    resolvePermissionDocuments("member", {}, { "send.messages": false }, "send.messages"),
    false,
  );
  assert.equal(
    resolvePermissionDocuments("member", { "send.messages": false }, {}, "send.messages"),
    false,
  );
  assert.equal(resolvePermissionDocuments("member", {}, {}, "send.messages"), true);
  assert.equal(resolvePermissionDocuments("member", {}, {}, "manage.roles"), false);
});
