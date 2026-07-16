import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createMediaUploadSessionSchema,
  createDmMessageSchema,
} from "@orrbit/shared";
import { sha256Hex } from "./blob.service.js";

describe("media schemas and checksum", () => {
  it("requires idempotency key for upload sessions", () => {
    const parsed = createMediaUploadSessionSchema.parse({
      filename: "photo.jpg",
      sizeBytes: 1024,
      idempotencyKey: "abc12345",
    });
    assert.equal(parsed.filename, "photo.jpg");
    assert.equal(parsed.sendAsDocument, false);
  });

  it("allows attachment-only DM messages", () => {
    const parsed = createDmMessageSchema.parse({
      content: "",
      clientMessageId: "client-msg-123456",
      attachmentIds: ["11111111-1111-1111-1111-111111111111"],
    });
    assert.equal(parsed.attachmentIds.length, 1);
  });

  it("rejects empty DM messages without attachments", () => {
    assert.throws(() =>
      createDmMessageSchema.parse({
        content: "   ",
        clientMessageId: "client-msg-123456",
        attachmentIds: [],
      }),
    );
  });

  it("computes stable sha256", () => {
    const hash = sha256Hex(Buffer.from("orrbit"));
    assert.equal(hash.length, 64);
    assert.equal(hash, sha256Hex(Buffer.from("orrbit")));
  });
});
