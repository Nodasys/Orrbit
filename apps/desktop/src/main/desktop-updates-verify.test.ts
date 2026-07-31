import assert from "node:assert/strict";
import { describe, test, before, after } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, generateKeyPairSync, createSign } from "node:crypto";
import { verifyUpdatePackage, timingSafeEqualHex } from "./desktop-updates-verify.js";

function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

describe("update package verification", () => {
  let dir: string;
  let pkgPath: string;
  const contents = Buffer.from("orrbit-installer-bytes");
  const goodSha = sha256(contents);

  before(() => {
    dir = mkdtempSync(join(tmpdir(), "orrbit-upd-"));
    pkgPath = join(dir, "pkg.bin");
    writeFileSync(pkgPath, contents);
  });

  after(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("timingSafeEqualHex compares correctly", () => {
    assert.equal(timingSafeEqualHex(goodSha, goodSha), true);
    assert.equal(timingSafeEqualHex(goodSha, "00"), false);
    assert.equal(timingSafeEqualHex("", ""), false);
  });

  test("missing file fails", async () => {
    const res = await verifyUpdatePackage({
      filePath: join(dir, "nope.bin"),
      expectedSha256: goodSha,
      signatureBase64: null,
      publicKeyPem: null,
    });
    assert.deepEqual(res, { ok: false, reason: "missing_file" });
  });

  test("missing checksum fails (never trusts an unchecksummed package)", async () => {
    const res = await verifyUpdatePackage({
      filePath: pkgPath,
      expectedSha256: null,
      signatureBase64: null,
      publicKeyPem: null,
    });
    assert.deepEqual(res, { ok: false, reason: "missing_checksum" });
  });

  test("checksum mismatch fails (tampered package)", async () => {
    const res = await verifyUpdatePackage({
      filePath: pkgPath,
      expectedSha256: sha256(Buffer.from("different")),
      signatureBase64: null,
      publicKeyPem: null,
    });
    assert.deepEqual(res, { ok: false, reason: "checksum_mismatch" });
  });

  test("package size mismatch fails before signature verification", async () => {
    const res = await verifyUpdatePackage({
      filePath: pkgPath,
      expectedSha256: goodSha,
      expectedSizeBytes: contents.length + 1,
      signatureBase64: null,
      publicKeyPem: null,
    });
    assert.deepEqual(res, { ok: false, reason: "size_mismatch" });
  });

  test("valid checksum, no signature required, passes", async () => {
    const res = await verifyUpdatePackage({
      filePath: pkgPath,
      expectedSha256: goodSha,
      signatureBase64: null,
      publicKeyPem: null,
    });
    assert.deepEqual(res, { ok: true });
  });

  test("signature required but missing fails", async () => {
    const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const res = await verifyUpdatePackage({
      filePath: pkgPath,
      expectedSha256: goodSha,
      signatureBase64: null,
      publicKeyPem: publicKey.export({ type: "pkcs1", format: "pem" }).toString(),
    });
    assert.deepEqual(res, { ok: false, reason: "missing_signature" });
  });

  test("invalid signature fails", async () => {
    const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const res = await verifyUpdatePackage({
      filePath: pkgPath,
      expectedSha256: goodSha,
      signatureBase64: Buffer.from("garbage").toString("base64"),
      publicKeyPem: publicKey.export({ type: "pkcs1", format: "pem" }).toString(),
    });
    assert.deepEqual(res, { ok: false, reason: "signature_invalid" });
  });

  test("valid signature over the sha256 digest passes", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    // The verifier signs the raw sha256 digest bytes (see verifyUpdatePackage).
    const signer = createSign("RSA-SHA256");
    signer.update(Buffer.from(goodSha, "hex"));
    signer.end();
    const signature = signer.sign(privateKey).toString("base64");
    const res = await verifyUpdatePackage({
      filePath: pkgPath,
      expectedSha256: goodSha,
      signatureBase64: signature,
      publicKeyPem: publicKey.export({ type: "pkcs1", format: "pem" }).toString(),
    });
    assert.deepEqual(res, { ok: true });
  });

  test("Authenticode rejects an unsigned package on Windows", {
    skip: process.platform !== "win32",
  }, async () => {
    const res = await verifyUpdatePackage({
      filePath: pkgPath,
      expectedSha256: goodSha,
      signatureBase64: null,
      publicKeyPem: null,
      requireAuthenticode: true,
    });
    assert.deepEqual(res, { ok: false, reason: "untrusted_authenticode" });
  });
});
