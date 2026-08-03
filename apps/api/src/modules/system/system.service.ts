import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { InstalledVersionDTO, SystemHealthDTO } from "@orrbit/shared";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { UpdaterClientError, updaterClient } from "../../lib/updater-client.js";
import { getBuildNumber, getInstalledVersion } from "../../lib/version.js";

const apiRoot = dirname(fileURLToPath(import.meta.url));

export function getLocalVersion(): InstalledVersionDTO {
  return {
    version: getInstalledVersion(),
    buildNumber: getBuildNumber(),
    channel: "stable",
    installedAt: null,
    releasePointer: null,
  };
}

export async function getInstalledVersionInfo(): Promise<InstalledVersionDTO> {
  try {
    return await updaterClient.getVersion();
  } catch (error) {
    if (error instanceof UpdaterClientError) return getLocalVersion();
    throw error;
  }
}

export async function getSystemHealth(): Promise<SystemHealthDTO> {
  const checks: SystemHealthDTO["checks"] = [];
  let status: SystemHealthDTO["status"] = "ok";

  checks.push({ name: "application", status: "ok" });

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.push({ name: "data_store", status: "ok" });
  } catch (error) {
    status = "down";
    checks.push({
      name: "data_store",
      status: "failed",
      message: error instanceof Error ? error.message : "Unavailable",
    });
  }

  try {
    const pong = await redis.ping();
    if (pong !== "PONG") throw new Error("Unexpected response");
    checks.push({ name: "cache", status: "ok" });
  } catch (error) {
    status = status === "down" ? "down" : "degraded";
    checks.push({
      name: "cache",
      status: "failed",
      message: error instanceof Error ? error.message : "Unavailable",
    });
  }

  const storageRoot = resolve(apiRoot, "../../../", env.STORAGE_LOCAL_DIR);
  if (existsSync(storageRoot)) {
    checks.push({ name: "persistent_storage", status: "ok" });
  } else {
    status = status === "down" ? "down" : "degraded";
    checks.push({
      name: "persistent_storage",
      status: "failed",
      message: "Storage directory is not accessible",
    });
  }

  let version = getInstalledVersion();
  try {
    version = (await updaterClient.getVersion()).version;
  } catch {
    /* use local VERSION file */
  }

  return {
    status,
    version,
    buildNumber: getBuildNumber(),
    checks,
  };
}
