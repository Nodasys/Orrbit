import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  categoryFromMimeOrExt,
  coerceVoiceCategory,
  detectMimeFromBuffer,
  isBlockedExtension,
  mimeTypesConsistent,
  sanitizeFilename,
} from "./mime.js";
import { inspectArchive } from "./processors/document.js";
import { sanitizeSvgOrThrow } from "./processors/image.js";

describe("media mime helpers", () => {
  it("sanitizes path traversal in filenames", () => {
    assert.equal(sanitizeFilename("../../etc/passwd"), "passwd");
    assert.equal(sanitizeFilename('a<b>"c|.txt'), "a_b__c_.txt");
  });

  it("blocks dangerous extensions", () => {
    assert.equal(isBlockedExtension("exe"), true);
    assert.equal(isBlockedExtension("png"), false);
  });

  it("detects PNG from magic bytes", async () => {
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      0x49, 0x48, 0x44, 0x52,
    ]);
    const detected = await detectMimeFromBuffer(png, "bin");
    assert.equal(detected.mime, "image/png");
    assert.equal(categoryFromMimeOrExt(detected.mime, detected.ext), "image");
  });

  it("rejects unsafe SVG", () => {
    assert.throws(() => sanitizeSvgOrThrow('<svg onload="alert(1)"></svg>'));
  });

  it("coerces audio-only webm voice uploads away from video", () => {
    assert.equal(
      coerceVoiceCategory("video", {
        isVoiceMessage: true,
        detectedMime: "video/webm",
        detectedExt: "webm",
      }),
      "voice",
    );
    assert.equal(
      coerceVoiceCategory("video", {
        filename: "voice-123.webm",
        detectedMime: "video/webm",
        detectedExt: "webm",
      }),
      "voice",
    );
    assert.equal(
      coerceVoiceCategory("video", {
        filename: "clip.webm",
        detectedMime: "video/webm",
        detectedExt: "webm",
      }),
      "video",
    );
  });

  it("rejects zip bomb-like archives", () => {
    // Minimal local file header claiming huge uncompressed size.
    const header = Buffer.alloc(60);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt32LE(100, 18); // compressed
    header.writeUInt32LE(200_000_000, 22); // uncompressed
    header.writeUInt16LE(0, 26);
    header.writeUInt16LE(0, 28);
    assert.throws(() => inspectArchive(header));
  });

  it("rejects declared MIME mismatches but permits recorder voice aliases", () => {
    assert.equal(mimeTypesConsistent("image/jpeg", "image/png"), false);
    assert.equal(mimeTypesConsistent("application/octet-stream", "image/png"), true);
    assert.equal(mimeTypesConsistent("audio/webm", "video/webm", true), true);
  });
});
