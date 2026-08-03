import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { hostname, networkInterfaces } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { NetworkOptionsDTO, NetworkTestResultDTO } from "@orrbit/shared";
import { env } from "../../config/env.js";

const apiRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(apiRoot, "../../../..");

const RESERVED_PORTS = new Set([22, 25, 53, 80, 443, 5432, 6379]);

function localIpAddress(): string | null {
  const nets = networkInterfaces();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === "IPv4" && !entry.internal) {
        return entry.address;
      }
    }
  }
  return null;
}

export function buildAccessUrl(
  localNetworkAccess: boolean,
  port: number,
  customHost?: string,
): string {
  if (!localNetworkAccess) {
    return `http://localhost:${port}`;
  }
  const host = customHost?.trim() || localIpAddress() || "localhost";
  return `http://${host}:${port}`;
}

export async function getNetworkOptions(): Promise<NetworkOptionsDTO> {
  const port = env.API_PORT;
  const suggestedHostname = hostname().split(".")[0] || "orrbit";
  return {
    localOnly: true,
    suggestedHostname,
    suggestedPort: port,
    currentAccessUrl: buildAccessUrl(false, port),
    localNetworkAccessAvailable: localIpAddress() !== null,
  };
}

export async function isPortAvailable(port: number): Promise<boolean> {
  if (RESERVED_PORTS.has(port)) return false;
  return new Promise((resolvePromise) => {
    const server = createServer();
    server.once("error", () => resolvePromise(false));
    server.once("listening", () => {
      server.close(() => resolvePromise(true));
    });
    server.listen(port, "0.0.0.0");
  });
}

export async function testNetwork(config: {
  localNetworkAccess: boolean;
  hostname?: string;
  port?: number;
}): Promise<NetworkTestResultDTO> {
  const port = config.port ?? env.API_PORT;
  if (port < 1024 || port > 65535) {
    return {
      ok: false,
      message: "The selected port is not valid",
      accessUrl: null,
      qrCodeDataUrl: null,
    };
  }
  const available = await isPortAvailable(port);
  if (!available && port !== env.API_PORT) {
    return {
      ok: false,
      message: "This port is already in use",
      accessUrl: null,
      qrCodeDataUrl: null,
    };
  }

  const accessUrl = buildAccessUrl(config.localNetworkAccess, port, config.hostname);
  let qrCodeDataUrl: string | null = null;
  if (config.localNetworkAccess) {
    try {
      const QRCode = await import("qrcode");
      qrCodeDataUrl = await QRCode.toDataURL(accessUrl, { margin: 1, width: 180 });
    } catch {
      qrCodeDataUrl = null;
    }
  }

  return {
    ok: true,
    message: config.localNetworkAccess
      ? "Other devices on your network can use this address"
      : "Orrbit will be available on this device",
    accessUrl,
    qrCodeDataUrl,
  };
}

export async function applyNetworkConfig(config: {
  localNetworkAccess: boolean;
  hostname?: string;
  port?: number;
}): Promise<string> {
  const port = config.port ?? env.API_PORT;
  const accessUrl = buildAccessUrl(config.localNetworkAccess, port, config.hostname);
  const markerDir = join(repoRoot, "data", "installation");
  await mkdir(markerDir, { recursive: true });
  await writeFile(
    join(markerDir, "network.json"),
    JSON.stringify(
      {
        localNetworkAccess: config.localNetworkAccess,
        hostname: config.hostname ?? null,
        port,
        accessUrl,
        appliedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  return accessUrl;
}

export async function verifyNetworkConfig(config: {
  localNetworkAccess: boolean;
  port?: number;
}): Promise<boolean> {
  const result = await testNetwork(config);
  return result.ok;
}
