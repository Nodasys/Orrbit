import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { BadRequestError } from "../../lib/errors.js";

const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal", "metadata.google"]);

export function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part))) return true;
  const a = parts[0]!;
  const b = parts[1]!;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::1" || normalized === "::") return true;
  if (normalized.startsWith("fe80:")) return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  if (normalized.startsWith("ff")) return true;
  if (normalized.startsWith("::ffff:")) {
    const mapped = normalized.slice(7);
    return isPrivateIPv4(mapped.includes(".") ? mapped : mapped);
  }
  return false;
}

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  if (net.isIPv6(ip)) return isPrivateIPv6(ip);
  return true;
}

export async function resolvePublicAddresses(
  hostname: string,
): Promise<Array<{ address: string; family: 4 | 6 }>> {
  const lower = hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(lower)) throw new BadRequestError("URL not allowed");
  if (lower.endsWith(".local") || lower.endsWith(".internal")) {
    throw new BadRequestError("URL not allowed");
  }
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) throw new BadRequestError("URL not allowed");
    return [{ address: hostname, family: net.isIPv6(hostname) ? 6 : 4 }];
  }
  const addresses = await dns.lookup(hostname, { all: true, verbatim: true });
  const publicOnes = addresses
    .filter((item) => !isPrivateIp(item.address))
    .map((item) => ({
      address: item.address,
      family: (item.family === 6 ? 6 : 4) as 4 | 6,
    }));
  if (publicOnes.length === 0) throw new BadRequestError("URL not allowed");
  return publicOnes;
}

export interface PinnedHttpResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

/**
 * Connect using a DNS-pinned address so a rebinding race cannot retarget the TCP connection.
 * Does not follow redirects — caller must re-validate each Location.
 */
export async function pinnedHttpRequest(
  url: URL,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeoutMs: number;
    maxBodyBytes: number;
    pinned?: { address: string; family: 4 | 6 };
  },
): Promise<PinnedHttpResponse> {
  const pinned = options.pinned ?? (await resolvePublicAddresses(url.hostname))[0]!;
  const lib = url.protocol === "https:" ? https : http;
  const headers = {
    Host: url.host,
    Connection: "close",
    ...options.headers,
  };

  return new Promise((resolve, reject) => {
    const req = lib.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method: options.method ?? "GET",
        headers,
        servername: url.hostname,
        lookup: (_hostname, _opts, callback) => {
          callback(null, pinned.address, pinned.family);
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > options.maxBodyBytes) {
            req.destroy();
            reject(new Error("body too large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
        res.on("error", reject);
      },
    );
    req.setTimeout(options.timeoutMs, () => {
      req.destroy();
      reject(new Error("timeout"));
    });
    req.on("error", reject);
    req.end(options.body);
  });
}
