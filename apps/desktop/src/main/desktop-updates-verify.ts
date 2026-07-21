import { createHash, createVerify, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, unlinkSync } from "node:fs";
import { finished } from "node:stream/promises";

export async function sha256File(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  const stream = createReadStream(filePath);
  stream.on("data", (chunk) => hash.update(chunk));
  await finished(stream);
  return hash.digest("hex");
}

export function normalizeHex(value: string): string {
  return value.trim().toLowerCase().replace(/^0x/, "");
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(normalizeHex(a), "hex");
  const right = Buffer.from(normalizeHex(b), "hex");
  if (left.length === 0 || left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Verify package integrity.
 * - sha256 is required for any downloaded installer.
 * - RSA/SHA256 signature is verified when a public key is configured.
 */
export async function verifyUpdatePackage(input: {
  filePath: string;
  expectedSha256: string | null;
  signatureBase64: string | null;
  publicKeyPem: string | null;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!existsSync(input.filePath)) {
    return { ok: false, reason: "missing_file" };
  }
  if (!input.expectedSha256) {
    return { ok: false, reason: "missing_checksum" };
  }

  const actual = await sha256File(input.filePath);
  if (!timingSafeEqualHex(actual, input.expectedSha256)) {
    return { ok: false, reason: "checksum_mismatch" };
  }

  if (input.publicKeyPem) {
    if (!input.signatureBase64) {
      return { ok: false, reason: "missing_signature" };
    }
    try {
      const verifier = createVerify("RSA-SHA256");
      verifier.update(Buffer.from(normalizeHex(actual), "hex"));
      verifier.end();
      const signature = Buffer.from(input.signatureBase64, "base64");
      if (!verifier.verify(input.publicKeyPem, signature)) {
        return { ok: false, reason: "signature_invalid" };
      }
    } catch {
      return { ok: false, reason: "signature_invalid" };
    }
  }

  return { ok: true };
}

export function safeUnlink(filePath: string | null | undefined): void {
  if (!filePath || !existsSync(filePath)) return;
  try {
    unlinkSync(filePath);
  } catch {
    /* ignore */
  }
}
