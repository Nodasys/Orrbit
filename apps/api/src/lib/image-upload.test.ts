import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  detectImageMimeFromBuffer,
  readImageDimensions,
  validateUploadedImageBuffer,
} from "../lib/image-upload.js";

function pngBuffer(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(24);
  buffer.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

describe("image upload validation", () => {
  test("detects png signature", () => {
    const buffer = pngBuffer(512, 512);
    assert.equal(detectImageMimeFromBuffer(buffer), "image/png");
  });

  test("reads png dimensions", () => {
    const dimensions = readImageDimensions(pngBuffer(512, 512), "image/png");
    assert.deepEqual(dimensions, { width: 512, height: 512 });
  });

  test("accepts valid png upload", () => {
    const validated = validateUploadedImageBuffer(pngBuffer(512, 512), "image/png", {
      maxBytes: 2 * 1024 * 1024,
      minWidth: 128,
      minHeight: 128,
      maxWidth: 2048,
      maxHeight: 2048,
    });
    assert.equal(validated.extension, ".png");
    assert.equal(validated.width, 512);
  });

  test("rejects invalid buffer", () => {
    assert.throws(
      () =>
        validateUploadedImageBuffer(Buffer.from("not-an-image"), "image/png", {
          maxBytes: 1024,
          minWidth: 128,
          minHeight: 128,
          maxWidth: 2048,
          maxHeight: 2048,
        }),
      /Choose a JPG, PNG, or WebP image/,
    );
  });

  test("rejects dimensions that are too small", () => {
    assert.throws(
      () =>
        validateUploadedImageBuffer(pngBuffer(64, 64), "image/png", {
          maxBytes: 1024 * 1024,
          minWidth: 128,
          minHeight: 128,
          maxWidth: 2048,
          maxHeight: 2048,
        }),
      /at least 128 × 128/,
    );
  });

  test("rejects mime mismatch", () => {
    assert.throws(
      () =>
        validateUploadedImageBuffer(pngBuffer(512, 512), "image/jpeg", {
          maxBytes: 1024 * 1024,
          minWidth: 128,
          minHeight: 128,
          maxWidth: 2048,
          maxHeight: 2048,
        }),
      /does not match its image type/,
    );
  });
});
