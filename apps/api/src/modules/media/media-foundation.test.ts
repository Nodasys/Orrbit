import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { describe, it } from "node:test";
import { isPublicUploadPath } from "../../lib/public-upload-path.js";
import { shouldQuarantineScan } from "./antivirus.js";
import { parseByteRange } from "./delivery-policy.js";
import { createLocalStorageAdapter } from "./storage/local.js";

describe("media foundation security boundaries", () => {
  it("never exposes message media through the public static path", () => {
    assert.equal(isPublicUploadPath("avatars/a.png"), true);
    assert.equal(isPublicUploadPath("workspace-icons/a.png"), true);
    assert.equal(isPublicUploadPath("dm-group-icons/a.png"), true);
    assert.equal(isPublicUploadPath("media/attachments/a.png"), false);
    assert.equal(isPublicUploadPath("../media/a.png"), false);
  });

  it("parses bounded and suffix ranges", () => {
    assert.deepEqual(parseByteRange("bytes=10-19", 100), { start: 10, end: 19 });
    assert.deepEqual(parseByteRange("bytes=-10", 100), { start: 90, end: 99 });
    assert.deepEqual(parseByteRange("bytes=90-", 100), { start: 90, end: 99 });
    assert.equal(parseByteRange("bytes=100-101", 100), "invalid");
    assert.equal(parseByteRange("bytes=20-10", 100), "invalid");
  });

  it("fails closed for rejected files and unavailable scans on risky types", () => {
    assert.equal(shouldQuarantineScan({ status: "rejected" }, false), true);
    assert.equal(shouldQuarantineScan({ status: "unavailable" }, true), true);
    assert.equal(shouldQuarantineScan({ status: "unavailable" }, false), false);
    assert.equal(shouldQuarantineScan({ status: "clean" }, true), false);
  });

  it("round-trips, ranges, accounts, deletes, and confines local objects", async () => {
    const root = await mkdtemp(join(tmpdir(), "orrbit-media-"));
    try {
      const storage = createLocalStorageAdapter(root);
      await storage.putObject({
        key: "documents/a.bin",
        body: Readable.from(Buffer.from("0123456789")),
        contentType: "application/octet-stream",
      });
      assert.equal(await storage.healthCheck(), true);
      assert.equal(await storage.exists("documents/a.bin"), true);
      assert.deepEqual(await storage.getObjectBuffer("documents/a.bin"), Buffer.from("0123456789"));
      const range = await storage.getObjectRange("documents/a.bin", 3, 6);
      const chunks: Buffer[] = [];
      for await (const chunk of range.body) chunks.push(Buffer.from(chunk));
      assert.deepEqual(Buffer.concat(chunks), Buffer.from("3456"));
      assert.equal(range.contentLength, 4);
      assert.equal(await storage.usedBytes(), 10);
      await assert.rejects(() =>
        storage.putObject({
          key: "../escape.bin",
          body: Buffer.from("x"),
          contentType: "application/octet-stream",
        }),
      );
      await assert.rejects(() => storage.getObjectBuffer("a/../../escape.bin"));
      await storage.deleteObject("documents/a.bin");
      assert.equal(await storage.exists("documents/a.bin"), false);
      await storage.deleteObject("documents/missing.bin");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
