import dns from "node:dns/promises";
import net from "node:net";
import {
  extractUrls,
  isSafeExternalUrl,
  type LinkPreviewDTO,
  type LinkPreviewStatus,
} from "@orrbit/shared";
import { BadRequestError } from "../../lib/errors.js";
import { toMessageDTO } from "../../lib/mappers.js";
import { prisma } from "../../lib/prisma.js";
import { enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { redis } from "../../lib/redis.js";
import { getInstalledVersion } from "../../lib/version.js";
import { emitMessageUpdated } from "../../websocket/emitter.js";
import { isFeatureEnabled } from "../feature-flags/feature-flag.service.js";
import {
  getAccessibleChannelIds,
  getMemberDisplayNames,
  mentionMessageSelect,
} from "../messages/mention.service.js";

const PREVIEW_USER_AGENT = "OrrbitLinkPreview/1.0";
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 5000;
const MAX_BODY_BYTES = 512_000;
const CACHE_TTL_SECONDS = 86_400;
const PREVIEW_EXPIRY_HOURS = 24;

const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal", "metadata.google"]);

function isPrivateIPv4(ip: string): boolean {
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

function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::1" || normalized === "::") return true;
  if (normalized.startsWith("fe80:")) return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  if (normalized.startsWith("::ffff:")) {
    return isPrivateIPv4(normalized.slice(7));
  }
  return false;
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  if (net.isIPv6(ip)) return isPrivateIPv6(ip);
  return true;
}

async function assertSafeHost(hostname: string): Promise<void> {
  const lower = hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(lower)) throw new BadRequestError("URL not allowed");
  if (lower.endsWith(".local") || lower.endsWith(".internal")) {
    throw new BadRequestError("URL not allowed");
  }
  const addresses = await dns.lookup(hostname, { all: true });
  if (addresses.length === 0) throw new BadRequestError("URL not allowed");
  for (const { address } of addresses) {
    if (isPrivateIp(address)) throw new BadRequestError("URL not allowed");
  }
}

async function assertSafeUrl(urlStr: string): Promise<URL> {
  if (!isSafeExternalUrl(urlStr)) throw new BadRequestError("URL not allowed");
  const url = new URL(urlStr);
  await assertSafeHost(url.hostname);
  return url;
}

function normalizeUrl(url: URL): string {
  const clone = new URL(url.toString());
  clone.hash = "";
  return clone.toString();
}

function sanitizeMeta(value: string | null | undefined, maxLen: number): string | null {
  if (!value) return null;
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/<[^>]*>/g, "")
    .trim()
    .slice(0, maxLen);
  return cleaned || null;
}

function parseMetaTags(html: string): {
  title?: string;
  description?: string;
  imageUrl?: string;
} {
  const og = (prop: string) => {
    const forward = html.match(
      new RegExp(`<meta[^>]+property=["']og:${prop}["'][^>]+content=["']([^"']+)["']`, "i"),
    );
    if (forward?.[1]) return forward[1];
    const reverse = html.match(
      new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:${prop}["']`, "i"),
    );
    return reverse?.[1];
  };

  const title = og("title") ?? html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ?? undefined;
  const description =
    og("description") ??
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1];
  const imageUrl = og("image");

  return {
    title: sanitizeMeta(title, 300) ?? undefined,
    description: sanitizeMeta(description, 500) ?? undefined,
    imageUrl: sanitizeMeta(imageUrl, 2000) ?? undefined,
  };
}

async function fetchHtmlWithRedirects(startUrl: URL): Promise<string | null> {
  let current = startUrl;
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect++) {
    await assertSafeHost(current.hostname);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(current.toString(), {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": PREVIEW_USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) return null;
        const next = new URL(location, current);
        if (!isSafeExternalUrl(next.toString())) return null;
        current = next;
        continue;
      }

      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
        return null;
      }

      const reader = response.body?.getReader();
      if (!reader) return null;

      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_BODY_BYTES) return null;
        chunks.push(value);
      }

      const decoder = new TextDecoder("utf-8", { fatal: false });
      return decoder.decode(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))));
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

function toLinkPreviewDTO(row: {
  id: string;
  url: string;
  domain: string | null;
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  faviconUrl: string | null;
  status: LinkPreviewStatus;
}): LinkPreviewDTO {
  return {
    id: row.id,
    url: row.url,
    domain: row.domain,
    title: row.title,
    description: row.description,
    imageUrl: row.imageUrl,
    faviconUrl: row.faviconUrl,
    status: row.status,
  };
}

async function cachePreview(dto: LinkPreviewDTO, normalizedUrl: string): Promise<void> {
  await redis.setex(`linkpreview:${normalizedUrl}`, CACHE_TTL_SECONDS, JSON.stringify(dto));
}

function buildFailedPreview(urlStr: string, reason?: string): LinkPreviewDTO {
  let domain: string | null = null;
  try {
    domain = new URL(urlStr).hostname.replace(/^www\./i, "");
  } catch {
    domain = null;
  }
  return {
    id: `failed-${Buffer.from(urlStr).toString("base64url").slice(0, 24)}`,
    url: urlStr,
    domain,
    title: null,
    description: reason ?? null,
    imageUrl: null,
    faviconUrl: null,
    status: "failed",
  };
}

export async function getOrFetchLinkPreview(
  userId: string,
  urlStr: string,
): Promise<LinkPreviewDTO> {
  await enforceRateLimit(rateLimitKey("link-preview", userId), 30, 60);
  if (
    !(await isFeatureEnabled("linkPreviews", {
      userId,
      backendVersion: getInstalledVersion(),
    }))
  ) {
    return buildFailedPreview(urlStr, "Link previews are temporarily disabled");
  }

  let url: URL;
  try {
    url = await assertSafeUrl(urlStr);
  } catch (error) {
    const reason = error instanceof BadRequestError ? error.message : "URL not allowed";
    return buildFailedPreview(urlStr, reason);
  }

  const normalizedUrl = normalizeUrl(url);
  const cacheKey = `linkpreview:${normalizedUrl}`;

  const cached = await redis.get(cacheKey);
  if (cached) return JSON.parse(cached) as LinkPreviewDTO;

  const existing = await prisma.linkPreview.findUnique({
    where: { normalizedUrl },
  });
  if (
    existing &&
    existing.status === "ready" &&
    existing.expiresAt &&
    existing.expiresAt > new Date()
  ) {
    const dto = toLinkPreviewDTO(existing);
    await cachePreview(dto, normalizedUrl);
    return dto;
  }

  const expiresAt = new Date(Date.now() + PREVIEW_EXPIRY_HOURS * 60 * 60 * 1000);
  const domain = url.hostname.replace(/^www\./i, "");
  const faviconUrl = `${url.protocol}//${url.host}/favicon.ico`;

  let status: LinkPreviewStatus = "failed";
  let title: string | null = null;
  let description: string | null = null;
  let imageUrl: string | null = null;

  const html = await fetchHtmlWithRedirects(url);
  if (html) {
    const meta = parseMetaTags(html);
    title = meta.title ?? null;
    description = meta.description ?? null;
    imageUrl = null;
    if (meta.imageUrl) {
      try {
        const absolute = new URL(meta.imageUrl, url).toString();
        await assertSafeUrl(absolute);
        imageUrl = sanitizeMeta(absolute, 2000);
      } catch {
        imageUrl = null;
      }
    }
    status = title || description || imageUrl ? "ready" : "unsupported";
  }

  const row = await prisma.linkPreview.upsert({
    where: { normalizedUrl },
    create: {
      url: url.toString(),
      normalizedUrl,
      domain,
      title,
      description,
      imageUrl,
      faviconUrl,
      status,
      fetchedAt: new Date(),
      expiresAt,
    },
    update: {
      url: url.toString(),
      domain,
      title,
      description,
      imageUrl,
      faviconUrl,
      status,
      fetchedAt: new Date(),
      expiresAt,
    },
  });

  const dto = toLinkPreviewDTO(row);
  if (dto.status === "ready") {
    await cachePreview(dto, normalizedUrl);
  }
  return dto;
}

export async function attachLinkPreviewsToMessage(
  messageId: string,
  channelId: string,
  workspaceId: string,
  userId: string,
  content: string,
): Promise<void> {
  if (
    !(await isFeatureEnabled("linkPreviews", {
      userId,
      workspaceId,
      backendVersion: getInstalledVersion(),
    }))
  ) {
    return;
  }
  const urls = extractUrls(content, 2);
  if (urls.length === 0) return;

  const previews: LinkPreviewDTO[] = [];
  for (let index = 0; index < urls.length; index++) {
    try {
      const preview = await getOrFetchLinkPreview(userId, urls[index]!);
      if (preview.status !== "ready") continue;
      previews.push(preview);
      await prisma.messageLinkPreview.upsert({
        where: {
          messageId_linkPreviewId: {
            messageId,
            linkPreviewId: preview.id,
          },
        },
        create: {
          messageId,
          linkPreviewId: preview.id,
          sortOrder: index,
        },
        update: { sortOrder: index },
      });
    } catch {
      /* preview failures must not affect message delivery */
    }
  }

  if (previews.length === 0) return;

  const message = await prisma.message.findFirst({
    where: { id: messageId, deletedAt: null },
    select: mentionMessageSelect,
  });
  if (!message) return;

  const [accessibleChannelIds, memberDisplayNames] = await Promise.all([
    getAccessibleChannelIds(userId, workspaceId),
    getMemberDisplayNames(workspaceId),
  ]);

  const dto = toMessageDTO(message, { accessibleChannelIds, memberDisplayNames });
  emitMessageUpdated(channelId, dto);
}
