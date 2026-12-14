import assert from "node:assert/strict";
import test from "node:test";
import { buildRendererCsp } from "./csp-policy.js";

test("CSP includes validated instance origins and blocks eval", () => {
  const csp = buildRendererCsp({
    apiBaseUrl: "https://chat.example.com/api",
    isDev: false,
  });
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /https:\/\/chat\.example\.com/);
  assert.match(csp, /wss:\/\/chat\.example\.com/);
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
  assert.doesNotMatch(csp, /connect-src[^;]* http:/);
});

test("dev CSP allows localhost connect and the Vite refresh script", () => {
  const csp = buildRendererCsp({ apiBaseUrl: null, isDev: true });
  assert.match(csp, /localhost:\*/);
  assert.match(csp, /script-src 'self' 'unsafe-inline'/);
  assert.doesNotMatch(csp, /unsafe-eval/);
});
