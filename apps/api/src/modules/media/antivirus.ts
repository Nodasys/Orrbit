import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { env } from "../../config/env.js";
import { getMediaTempRoot } from "./storage/index.js";

export interface MalwareScanResult {
  status: "clean" | "rejected" | "unavailable";
  reason?: string;
}

export function shouldQuarantineScan(result: MalwareScanResult, riskyType: boolean): boolean {
  return result.status === "rejected" || (result.status === "unavailable" && riskyType);
}

/** Integration point for ClamAV / external scanners; unavailable is never reported as clean. */
export async function scanBufferForMalware(buffer: Buffer): Promise<MalwareScanResult> {
  if (!env.ANTIVIRUS_ENABLED) {
    return { status: "unavailable", reason: "Antivirus scanning is disabled" };
  }
  const command = env.ANTIVIRUS_COMMAND?.trim();
  if (!command) {
    return { status: "unavailable", reason: "Antivirus command is not configured" };
  }

  const tempPath = join(getMediaTempRoot(), `av-${randomBytes(12).toString("hex")}.bin`);
  await mkdir(getMediaTempRoot(), { recursive: true });
  await writeFile(tempPath, buffer);
  try {
    const code = await new Promise<number>((resolve, reject) => {
      const child = spawn(command, [tempPath], { shell: false, timeout: 60_000 });
      child.on("error", reject);
      child.on("close", (exitCode) => resolve(exitCode ?? 1));
    });
    // ClamAV: 0 clean, 1 infected, 2 error
    if (code === 1) return { status: "rejected", reason: "Malware signature detected" };
    if (code !== 0) return { status: "unavailable", reason: "Antivirus scanner error" };
    return { status: "clean" };
  } catch (error) {
    return {
      status: "unavailable",
      reason: error instanceof Error ? error.message.slice(0, 300) : "Antivirus scanner error",
    };
  } finally {
    await rm(tempPath, { force: true });
  }
}
