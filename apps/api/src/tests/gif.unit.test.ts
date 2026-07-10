import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gifProviderModes, gifSafeSearchLevels } from "@orrbit/shared";
import { validateGifSignature } from "../modules/gifs/gif-media-storage.js";
import { toGifItemDTO, wrapNormalizedResults } from "../modules/gifs/providers/types.js";

describe("gif provider modes", () => {
  it("does not expose tenor in active modes", () => {
    assert.equal(gifProviderModes.includes("tenor" as never), false);
    assert.deepEqual([...gifProviderModes], ["disabled", "internal", "giphy", "custom"]);
  });

  it("uses workplace-safe search levels", () => {
    assert.deepEqual([...gifSafeSearchLevels], ["strict", "workplace", "moderate"]);
    assert.equal(gifSafeSearchLevels.includes("off" as never), false);
  });
});

describe("gif normalization", () => {
  it("maps normalized gif to renderer dto", () => {
    const dto = toGifItemDTO({
      provider: "internal",
      providerId: "abc",
      internalGifId: "abc",
      title: "Wave",
      previewUrl: "https://example.com/p.gif",
      mediaUrl: "https://example.com/m.gif",
      width: 100,
      height: 80,
    });
    assert.equal(dto.provider, "internal");
    assert.equal(dto.providerGifId, "abc");
    assert.equal(dto.internalGifId, "abc");
    assert.equal(dto.originalUrl, "https://example.com/m.gif");
  });

  it("returns externalOperational flag in search results", () => {
    const result = wrapNormalizedResults([], null, "internal", {
      gifsEnabled: true,
      uploadsEnabled: true,
      externalConfigured: false,
      externalOperational: false,
      message: null,
    });
    assert.equal(result.externalOperational, false);
    assert.equal(result.source, "internal");
  });
});

describe("gif upload validation", () => {
  it("accepts gif magic bytes", () => {
    const buffer = Buffer.from("GIF89a", "ascii");
    assert.equal(validateGifSignature(buffer, "image/gif"), true);
  });

  it("rejects mismatched content", () => {
    const buffer = Buffer.from("not-a-gif", "utf8");
    assert.equal(validateGifSignature(buffer, "image/gif"), false);
  });
});
