import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "../config/env.js";

export interface EncryptedPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion: number;
}

function decodeMasterKey(): Buffer {
  const key = Buffer.from(env.ENCRYPTION_MASTER_KEY, "base64");
  if (key.length < 32) {
    throw new Error("ENCRYPTION_MASTER_KEY must decode to at least 32 bytes");
  }
  return key.subarray(0, 32);
}

export function encryptString(
  plaintext: string,
  keyVersion = env.ENCRYPTION_KEY_VERSION,
): EncryptedPayload {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", decodeMasterKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    ciphertext: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyVersion,
  };
}

export function decryptString(payload: EncryptedPayload): string {
  if (payload.keyVersion !== env.ENCRYPTION_KEY_VERSION) {
    throw new Error(`Unsupported encryption key version: ${payload.keyVersion}`);
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    decodeMasterKey(),
    Buffer.from(payload.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(payload.authTag, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function encryptBuffer(
  data: Buffer,
  keyVersion = env.ENCRYPTION_KEY_VERSION,
): Omit<EncryptedPayload, "ciphertext"> & { ciphertext: Buffer } {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", decodeMasterKey(), iv);
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  return {
    ciphertext: encrypted,
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyVersion,
  };
}

export function decryptBuffer(payload: {
  ciphertext: Buffer;
  iv: string;
  authTag: string;
  keyVersion: number;
}): Buffer {
  if (payload.keyVersion !== env.ENCRYPTION_KEY_VERSION) {
    throw new Error(`Unsupported encryption key version: ${payload.keyVersion}`);
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    decodeMasterKey(),
    Buffer.from(payload.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(payload.authTag, "base64"));
  return Buffer.concat([decipher.update(payload.ciphertext), decipher.final()]);
}
