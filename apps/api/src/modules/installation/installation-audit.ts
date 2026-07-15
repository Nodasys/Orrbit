import { appendFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const apiRoot = dirname(fileURLToPath(import.meta.url));
const logDir = resolve(apiRoot, "../../../../data/installation/logs");
const logFile = join(logDir, "installation.log");

export async function logInstallation(event: string, details: Record<string, unknown> = {}): Promise<void> {
  await mkdir(logDir, { recursive: true });
  const entry = {
    at: new Date().toISOString(),
    event,
    ...details,
  };
  await appendFile(logFile, `${JSON.stringify(entry)}\n`, "utf8");
}
