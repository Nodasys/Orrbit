import { createHash, createVerify, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, statSync, unlinkSync } from "node:fs";
import { finished } from "node:stream/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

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
  expectedSizeBytes?: number | null;
  requireSignature?: boolean;
  requireAuthenticode?: boolean;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!existsSync(input.filePath)) {
    return { ok: false, reason: "missing_file" };
  }
  if (!input.expectedSha256) {
    return { ok: false, reason: "missing_checksum" };
  }
  if (
    input.expectedSizeBytes != null &&
    statSync(input.filePath).size !== input.expectedSizeBytes
  ) {
    return { ok: false, reason: "size_mismatch" };
  }

  const actual = await sha256File(input.filePath);
  if (!timingSafeEqualHex(actual, input.expectedSha256)) {
    return { ok: false, reason: "checksum_mismatch" };
  }

  if (input.requireSignature && !input.publicKeyPem) {
    return { ok: false, reason: "missing_public_key" };
  }
  if (input.publicKeyPem || input.requireSignature) {
    const publicKey = input.publicKeyPem;
    if (!publicKey) return { ok: false, reason: "missing_public_key" };
    if (!input.signatureBase64) {
      return { ok: false, reason: "missing_signature" };
    }
    try {
      const verifier = createVerify("RSA-SHA256");
      verifier.update(Buffer.from(normalizeHex(actual), "hex"));
      verifier.end();
      const signature = Buffer.from(input.signatureBase64, "base64");
      if (!verifier.verify(publicKey, signature)) {
        return { ok: false, reason: "signature_invalid" };
      }
    } catch {
      return { ok: false, reason: "signature_invalid" };
    }
  }

  if (input.requireAuthenticode) {
    try {
      const escaped = input.filePath.replace(/'/g, "''");
      const { stdout } = await execFileAsync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `Import-Module "$PSHOME\\Modules\\Microsoft.PowerShell.Security\\Microsoft.PowerShell.Security.psd1"; (Get-AuthenticodeSignature -LiteralPath '${escaped}').Status`,
        ],
        { windowsHide: true, timeout: 15_000 },
      );
      if (stdout.trim() !== "Valid") return { ok: false, reason: "untrusted_authenticode" };
    } catch {
      return { ok: false, reason: "authenticode_check_failed" };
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
