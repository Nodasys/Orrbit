import assert from "node:assert/strict";
import test from "node:test";
import { isSafeExternalUrl } from "./url-safety.js";

test("allows plain http(s) without credentials", () => {
  assert.equal(isSafeExternalUrl("https://example.com/path"), true);
  assert.equal(isSafeExternalUrl("http://example.com"), true);
});

test("rejects dangerous schemes and userinfo", () => {
  assert.equal(isSafeExternalUrl("javascript:alert(1)"), false);
  assert.equal(isSafeExternalUrl("file:///C:/Windows/System32"), false);
  assert.equal(isSafeExternalUrl("data:text/html,hi"), false);
  assert.equal(isSafeExternalUrl("orrbit://open/dm"), false);
  assert.equal(isSafeExternalUrl("https://user:password@example.com"), false);
});
