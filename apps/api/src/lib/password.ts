import argon2 from "argon2";

/** Hash a plaintext password using Argon2id (argon2 default). */
export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password);
}

/** Verify a plaintext password against a stored Argon2 hash. */
export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}
