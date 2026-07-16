import { spawn } from "node:child_process";
import { writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { env } from "../../config/env.js";
import { getMediaTempRoot } from "./storage/index.js";
import { BadRequestError } from "../../lib/errors.js";

/**
 * Integration point for ClamAV / external scanners.
 * When ANTIVIRUS_ENABLED is false, this is a no-op.
 */
export async function scanBufferForMalware(buffer: Buffer): Promise<void> {
  if (!env.ANTIVIRUS_ENABLED) return;
  const command = env.ANTIVIRUS_COMMAND?.trim();
  if (!command) {
    throw new BadRequestError("Antivirus is enabled but ANTIVIRUS_COMMAND is not configured");
  }

  const tempPath = join(getMediaTempRoot(), `av-${randomBytes(12).toString("hex")}.bin`);
  await writeFile(tempPath, buffer);
  try {
    const code = await new Promise<number>((resolve, reject) => {
      const child = spawn(command, [tempPath], { shell: false, timeout: 60_000 });
      child.on("error", reject);
      child.on("close", (exitCode) => resolve(exitCode ?? 1));
    });
    // ClamAV: 0 clean, 1 infected, 2 error
    if (code === 1) throw new BadRequestError("File failed antivirus scan");
    if (code !== 0) throw new BadRequestError("Antivirus scanner error");
  } finally {
    await rm(tempPath, { force: true });
  }
}
