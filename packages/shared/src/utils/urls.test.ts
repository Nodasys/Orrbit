import assert from "node:assert/strict";
import test from "node:test";
import { buildWorkspaceInviteUrl, normalizeInstanceUrl } from "./urls.js";

test("instance URLs require HTTPS remotely while preserving local and Raspberry modes", () => {
  assert.equal(normalizeInstanceUrl("http://example.com"), null);
  assert.deepEqual(normalizeInstanceUrl("chat.example.com"), {
    baseUrl: "https://chat.example.com",
    apiBaseUrl: "https://chat.example.com/api",
  });
  assert.equal(normalizeInstanceUrl("http://localhost:4000")?.baseUrl, "http://localhost:4000");
  assert.equal(
    normalizeInstanceUrl("http://192.168.1.21:4000", true)?.baseUrl,
    "http://192.168.1.21:4000",
  );
});

test("workspace invitation URLs use the configured instance, never the renderer origin", () => {
  assert.equal(
    buildWorkspaceInviteUrl("https://orrbit.example/", "Invite_2026"),
    "https://orrbit.example/invite/Invite_2026",
  );
  assert.equal(
    buildWorkspaceInviteUrl("http://localhost:4000", "Invite_2026"),
    "http://localhost:4000/invite/Invite_2026",
  );
  assert.throws(() => buildWorkspaceInviteUrl("file:///", "Invite_2026"));
});
