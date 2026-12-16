import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { isIP, setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { join } from "node:path";

/**
 * The API allows the dev origin http://localhost:5173, not http://127.0.0.1:5173.
 * Vite still binds 127.0.0.1 because Windows connects to that address for "localhost".
 */
export function rendererDevUrl(raw: string): string {
  try {
    const url = new URL(raw);
    if (url.hostname === "127.0.0.1" || url.hostname === "::1" || url.hostname === "[::1]") {
      url.hostname = "localhost";
    }
    return url.toString();
  } catch {
    return raw;
  }
}

export function activePublicHostname(settings: unknown): string | null {
  if (!settings || typeof settings !== "object") return null;
  const record = settings as { activeInstanceId?: unknown; instances?: unknown };
  if (typeof record.activeInstanceId !== "string" || !Array.isArray(record.instances)) return null;
  const active = record.instances.find(
    (item) =>
      !!item &&
      typeof item === "object" &&
      (item as { id?: unknown }).id === record.activeInstanceId,
  ) as { baseUrl?: unknown } | undefined;
  if (!active || typeof active.baseUrl !== "string") return null;
  try {
    const url = new URL(active.baseUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!hostname || hostname === "localhost" || hostname.endsWith(".local") || isIP(hostname)) {
      return null;
    }
    if (!/^[a-z0-9.-]+$/.test(hostname)) return null;
    return hostname;
  } catch {
    return null;
  }
}

export function activePublicPort(settings: unknown): number {
  if (!settings || typeof settings !== "object") return 443;
  const record = settings as { activeInstanceId?: unknown; instances?: unknown };
  if (!Array.isArray(record.instances)) return 443;
  const active = record.instances.find(
    (item) =>
      !!item &&
      typeof item === "object" &&
      (item as { id?: unknown }).id === record.activeInstanceId,
  ) as { baseUrl?: unknown } | undefined;
  if (!active || typeof active.baseUrl !== "string") return 443;
  try {
    const url = new URL(active.baseUrl);
    if (url.port) return Number(url.port);
    return url.protocol === "http:" ? 80 : 443;
  } catch {
    return 443;
  }
}

/** Chromium rule that keeps the hostname (and certificate) but dials one IPv4 address. */
export function hostResolverRule(hostname: string, address: string): string | null {
  if (!/^[a-z0-9.-]+$/.test(hostname) || isIP(address) !== 4) return null;
  return `MAP ${hostname} ${address}`;
}

export interface Ipv4Probe {
  /** First A record, or null when the name could not be resolved. */
  resolved: string | null;
  connected: boolean;
}

/**
 * Which address to dial. Right after boot or on slow Wi-Fi the probe can fail although the server
 * is fine; the address that worked last time is then a better guess than a possibly dead IPv6.
 * DNS wins when it names another address, so a moved server is still followed.
 */
export function choosePinnedAddress(
  hostname: string,
  probe: Ipv4Probe,
  remembered: unknown,
): string | null {
  if (probe.resolved && isIP(probe.resolved) === 4) {
    if (probe.connected) return probe.resolved;
    const known = rememberedAddress(hostname, remembered);
    return known === probe.resolved ? known : null;
  }
  return rememberedAddress(hostname, remembered);
}

function rememberedAddress(hostname: string, remembered: unknown): string | null {
  if (!remembered || typeof remembered !== "object") return null;
  const record = remembered as { hostname?: unknown; address?: unknown };
  return record.hostname === hostname &&
    typeof record.address === "string" &&
    isIP(record.address) === 4
    ? record.address
    : null;
}

/**
 * Pins the active public host to one IPv4 for this process. An AAAA record that stops answering
 * makes Chromium fail the request instead of using IPv4. Drop the pin when that fallback is
 * reliable, or when the address must follow DNS inside one run.
 */
export function pinActiveInstanceToReachableIpv4(): void {
  // Requests from the main process (session refresh, updates) go through Node, which gives each
  // address 250 ms by default: too short for a slow link, so a good address gets skipped.
  setDefaultAutoSelectFamilyAttemptTimeout(1_000);

  const { app } = createRequire(import.meta.url)("electron") as typeof import("electron");
  const read = (name: string): unknown => {
    try {
      return JSON.parse(readFileSync(join(app.getPath("userData"), name), "utf8"));
    } catch {
      return null;
    }
  };
  const settings = read("instance-connection.json");
  const hostname = activePublicHostname(settings);
  if (!hostname) return;
  const remembered = read("network-address.json");
  const probe = probeIpv4(hostname, activePublicPort(settings));
  const address = choosePinnedAddress(hostname, probe, remembered);
  const rule = address ? hostResolverRule(hostname, address) : null;
  if (!address || !rule) return;
  app.commandLine.appendSwitch("host-resolver-rules", rule);
  if (probe.connected && rememberedAddress(hostname, remembered) !== address) {
    try {
      writeFileSync(
        join(app.getPath("userData"), "network-address.json"),
        JSON.stringify({ hostname, address }),
      );
    } catch {
      // Only costs the shortcut on the next start.
    }
  }
}

function probeIpv4(hostname: string, port: number): Ipv4Probe {
  const script = `
    const dns = require("node:dns").promises;
    const net = require("node:net");
    const host = process.env.ORRBIT_PIN_HOST;
    const port = Number(process.env.ORRBIT_PIN_PORT);
    const connect = (address) => new Promise((resolve) => {
      const socket = net.connect({ host: address, port, family: 4 });
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve(ok);
      };
      socket.setTimeout(1200);
      socket.once("connect", () => finish(true));
      socket.once("timeout", () => finish(false));
      socket.once("error", () => finish(false));
    });
    dns.resolve4(host).then(async (addresses) => {
      const address = addresses.find((item) => net.isIP(item) === 4);
      if (!address) return;
      process.stdout.write(address + "\\n");
      if (await connect(address)) process.stdout.write("ok");
    }).catch(() => {}).finally(() => process.exit(0));
  `;
  const result = spawnSync(process.execPath, ["-e", script], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      ORRBIT_PIN_HOST: hostname,
      ORRBIT_PIN_PORT: String(port),
    },
    encoding: "utf8",
    timeout: 2_000,
    windowsHide: true,
  });
  const [address = "", connected] = (result.stdout ?? "").trim().split("\n");
  return { resolved: isIP(address) === 4 ? address : null, connected: connected === "ok" };
}
