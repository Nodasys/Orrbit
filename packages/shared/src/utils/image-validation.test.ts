import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  AVATAR_IMAGE_PRESET,
  BANNER_16_9_IMAGE_PRESET,
  IMAGE_SOURCE_MAX_BYTES,
} from "../constants/image.js";
import {
  applyZoomDelta,
  computeMinimumCoverZoom,
  isIdentityTransform,
  normalizeCropArea,
  percentToZoom,
  zoomToPercent,
} from "../utils/image-crop-math.js";
import {
  extensionFromFilename,
  outputFilenameForPreset,
  validateImageDimensions,
  validateImageFileSelection,
} from "../utils/image-validation.js";

describe("image validation", () => {
  test("accepts valid JPG with matching extension", () => {
    const result = validateImageFileSelection(
      {
        name: "photo.JPG",
        type: "image/jpeg",
        size: 1024,
      },
      AVATAR_IMAGE_PRESET,
    );
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.normalizedMime, "image/jpeg");
      assert.equal(result.extension, ".jpg");
    }
  });

  test("accepts valid PNG and WebP", () => {
    assert.equal(
      validateImageFileSelection(
        { name: "a.png", type: "image/png", size: 100 },
        AVATAR_IMAGE_PRESET,
      ).ok,
      true,
    );
    assert.equal(
      validateImageFileSelection(
        { name: "a.webp", type: "image/webp", size: 100 },
        AVATAR_IMAGE_PRESET,
      ).ok,
      true,
    );
  });

  test("rejects invalid file type", () => {
    const result = validateImageFileSelection(
      { name: "doc.pdf", type: "application/pdf", size: 100 },
      AVATAR_IMAGE_PRESET,
    );
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "invalid_type");
  });

  test("rejects SVG", () => {
    const result = validateImageFileSelection(
      { name: "logo.svg", type: "image/svg+xml", size: 100 },
      AVATAR_IMAGE_PRESET,
    );
    assert.equal(result.ok, false);
  });

  test("rejects oversized source file", () => {
    const result = validateImageFileSelection(
      { name: "big.jpg", type: "image/jpeg", size: IMAGE_SOURCE_MAX_BYTES + 1 },
      AVATAR_IMAGE_PRESET,
    );
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "too_large");
  });

  test("rejects MIME/extension mismatch via missing extension", () => {
    const result = validateImageFileSelection(
      { name: "avatar", type: "image/jpeg", size: 100 },
      AVATAR_IMAGE_PRESET,
    );
    assert.equal(result.ok, false);
  });

  test("uppercase extension is accepted", () => {
    assert.equal(extensionFromFilename("PHOTO.JPEG"), ".jpeg");
  });

  test("rejects dimensions that are too small", () => {
    const failure = validateImageDimensions({ width: 64, height: 64 }, AVATAR_IMAGE_PRESET);
    assert.ok(failure);
    assert.equal(failure?.code, "too_small");
  });

  test("rejects extremely large decoded dimensions", () => {
    const failure = validateImageDimensions(
      { width: 9000, height: 9000 },
      AVATAR_IMAGE_PRESET,
    );
    assert.equal(failure?.code, "too_big_dimensions");
  });

  test("accepts banner minimum dimensions", () => {
    assert.equal(
      validateImageDimensions({ width: 640, height: 360 }, BANNER_16_9_IMAGE_PRESET),
      null,
    );
  });

  test("output filename uses preset format", () => {
    const name = outputFilenameForPreset(AVATAR_IMAGE_PRESET);
    assert.match(name, /^user-avatar-\d+\.webp$/);
  });
});

describe("image crop math", () => {
  test("minimum cover zoom prevents empty crop area", () => {
    const zoom = computeMinimumCoverZoom(400, 800, 300, 300);
    assert.ok(zoom >= 0.75);
  });

  test("normalize crop area prefers rounded values", () => {
    const normalized = normalizeCropArea({
      x: 1.2,
      xRound: 1,
      y: 2.2,
      yRound: 2,
      width: 100.4,
      widthRound: 100,
      height: 100.6,
      heightRound: 101,
    });
    assert.deepEqual(normalized, { x: 1, y: 2, width: 100, height: 101 });
  });

  test("apply zoom delta respects bounds", () => {
    assert.equal(applyZoomDelta(1.5, 0.2, 1, 3), 1.7);
    assert.equal(applyZoomDelta(2.9, 0.5, 1, 3), 3);
    assert.equal(applyZoomDelta(1.1, -0.5, 1, 3), 1);
  });

  test("zoom percent is relative to min cover zoom", () => {
    assert.equal(zoomToPercent(1, 1), 100);
    assert.equal(zoomToPercent(2, 1), 200);
    assert.equal(zoomToPercent(1.5, 1), 150);
    assert.equal(percentToZoom(200, 1, 4), 2);
    assert.equal(percentToZoom(50, 1, 4), 1);
  });

  test("identity transform detects unchanged editor state", () => {
    assert.equal(isIdentityTransform({ x: 0, y: 0 }, 1, 0, 1), true);
    assert.equal(isIdentityTransform({ x: 12, y: 0 }, 1, 0, 1), false);
    assert.equal(isIdentityTransform({ x: 0, y: 0 }, 1.2, 0, 1), false);
    assert.equal(isIdentityTransform({ x: 0, y: 0 }, 1, 90, 1), false);
  });
});
