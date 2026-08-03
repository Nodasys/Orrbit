import { createPublicKey, verify } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { UpdateManifest } from "@orrbit/shared";
import { logger } from "../logger.js";
import { paths } from "../paths.js";
import { computeSha256 } from "./checksum.js";

export interface SignatureVerificationResult {
  verified: boolean;
  skipped: boolean;
  reason?: string;
}

function decodePublicKey(raw: string): Buffer {
  const trimmed = raw.trim();
  if (trimmed.includes("BEGIN PUBLIC KEY")) {
    return Buffer.from(trimmed, "utf8");
  }
  return Buffer.from(trimmed, "base64");
}

export async function verifyPackageSignature(
  packagePath: string,
  manifest: UpdateManifest,
): Promise<SignatureVerificationResult> {
  if (!manifest.signature) {
    logger.info("Manifest has no signature; skipping signature verification");
    return { verified: true, skipped: true, reason: "no_signature_in_manifest" };
  }

  if (manifest.signature.algorithm !== "ed25519") {
    return {
      verified: false,
      skipped: false,
      reason: `unsupported_algorithm:${manifest.signature.algorithm}`,
    };
  }

  let publicKeyRaw: string;
  try {
    publicKeyRaw = await readFile(paths.releasePublicKeyFile, "utf8");
  } catch {
    return {
      verified: false,
      skipped: false,
      reason: "missing_public_key",
    };
  }

  try {
    const digest = await computeSha256(packagePath);
    const publicKey = createPublicKey({
      key: decodePublicKey(publicKeyRaw),
      format: "pem",
      type: "spki",
    });
    const signature = Buffer.from(manifest.signature.value, "base64");
    const valid = verify(null, Buffer.from(digest, "utf8"), publicKey, signature);
    if (!valid) {
      return { verified: false, skipped: false, reason: "signature_mismatch" };
    }
    logger.info("Package signature verified", {
      publicKeyId: manifest.signature.publicKeyId,
    });
    return { verified: true, skipped: false };
  } catch (error) {
    logger.error("Signature verification failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      verified: false,
      skipped: false,
      reason: "verification_error",
    };
  }
}
