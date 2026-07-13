import { config } from "../config.js";
import { logger } from "../logger.js";

export interface HealthCheckResult {
  healthy: boolean;
  checks: Array<{
    name: string;
    url: string;
    status: "ok" | "failed";
    message?: string;
  }>;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function checkEndpoint(
  name: string,
  path: string,
  timeoutMs: number,
): Promise<HealthCheckResult["checks"][number]> {
  const url = `${config.apiHealthBaseUrl}${path}`;
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      return {
        name,
        url,
        status: "failed",
        message: `HTTP ${response.status}`,
      };
    }
    const body = (await response.json().catch(() => ({}))) as { status?: string };
    if (body.status && body.status !== "ok") {
      return {
        name,
        url,
        status: "failed",
        message: `Unexpected status: ${body.status}`,
      };
    }
    return { name, url, status: "ok" };
  } catch (error) {
    return {
      name,
      url,
      status: "failed",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function validateServiceHealth(
  timeoutMs: number,
  retries = 5,
  retryDelayMs = 2000,
): Promise<HealthCheckResult> {
  const endpoints = [
    { name: "api_health", path: "/health" },
    { name: "api_system_health", path: "/api/system/health" },
  ];

  for (let attempt = 1; attempt <= retries; attempt += 1) {
    const checks = await Promise.all(
      endpoints.map((endpoint) => checkEndpoint(endpoint.name, endpoint.path, timeoutMs)),
    );
    const primary = checks.find((check) => check.name === "api_health");
    const secondary = checks.find((check) => check.name === "api_system_health");
    const primaryOk = primary?.status === "ok";
    const secondaryOk =
      secondary?.status === "ok" ||
      secondary?.message?.includes("HTTP 404") === true;
    const healthy = Boolean(primaryOk && secondaryOk);
    if (healthy) {
      logger.info("Health validation passed", { attempt, checks });
      return { healthy: true, checks };
    }

    logger.warn("Health validation attempt failed", { attempt, checks });
    if (attempt < retries) {
      await sleep(retryDelayMs);
    } else {
      return { healthy: false, checks };
    }
  }

  return { healthy: false, checks: [] };
}
