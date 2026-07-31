import { createVerify } from "node:crypto";
import { canonicalJson } from "@orrbit/shared";

export function desktopManifestSigningPayload(manifest: Record<string, unknown>): string {
  return canonicalJson(manifest, new Set(["manifestSignature"]));
}

export function verifyDesktopManifestSignature(
  manifest: Record<string, unknown>,
  publicKeyPem: string,
): boolean {
  if (typeof manifest.manifestSignature !== "string" || !manifest.manifestSignature) return false;
  try {
    const verifier = createVerify("RSA-SHA256");
    verifier.update(desktopManifestSigningPayload(manifest), "utf8");
    verifier.end();
    return verifier.verify(publicKeyPem, Buffer.from(manifest.manifestSignature, "base64"));
  } catch {
    return false;
  }
}
