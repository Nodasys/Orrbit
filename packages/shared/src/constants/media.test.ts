import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MEDIA_BLOCKED_EXTENSIONS,
  MEDIA_LIMITS,
  MEDIA_INLINE_SAFE_MIME,
} from "./media.js";

describe("media constants", () => {
  it("blocks dangerous executable extensions", () => {
    assert.ok(MEDIA_BLOCKED_EXTENSIONS.includes("exe"));
    assert.ok(MEDIA_BLOCKED_EXTENSIONS.includes("ps1"));
  });

  it("defines conservative default limits", () => {
    assert.equal(MEDIA_LIMITS.MAX_FILES_PER_MESSAGE, 10);
    assert.ok(MEDIA_LIMITS.IMAGE_MAX_PIXELS > 0);
  });

  it("allows safe inline mime types only", () => {
    assert.ok(MEDIA_INLINE_SAFE_MIME.has("image/jpeg"));
    assert.ok(!MEDIA_INLINE_SAFE_MIME.has("application/javascript"));
  });
});
