import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isSafeExternalUrl } from "./url-safety.js";

describe("external link safety", () => {
  test("allows http and https", () => {
    assert.equal(isSafeExternalUrl("http://example.com"), true);
    assert.equal(isSafeExternalUrl("https://example.com/path?q=1"), true);
  });

  test("rejects dangerous protocols", () => {
    for (const url of [
      "javascript:alert(1)",
      "file:///etc/passwd",
      "data:text/html,<script>alert(1)</script>",
      "blob:https://x",
      "vbscript:msgbox",
      "about:blank",
      "mailto:a@b.com",
      "ftp://host/file",
    ]) {
      assert.equal(isSafeExternalUrl(url), false, `should reject ${url}`);
    }
  });

  test("rejects malformed input", () => {
    assert.equal(isSafeExternalUrl("not a url"), false);
    assert.equal(isSafeExternalUrl(""), false);
  });
});
