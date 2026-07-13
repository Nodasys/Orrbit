import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";

export async function computeSha256(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(filePath), hash);
  return hash.digest("hex");
}

export async function verifySha256(filePath: string, expected: string): Promise<boolean> {
  const actual = await computeSha256(filePath);
  return actual.toLowerCase() === expected.toLowerCase();
}
