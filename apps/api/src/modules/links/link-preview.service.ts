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
import { pinnedHttpRequest, resolvePublicAddresses } from "./ssrf-guard.js";

const PREVIEW_USER_AGENT = "OrrbitLinkPreview/1.0";
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 5000;
const MAX_BODY_BYTES = 512_000;
const CACHE_TTL_SECONDS = 86_400;
const PREVIEW_EXPIRY_HOURS = 24;

async function assertSafeUrl(urlStr: string): Promise<URL> {
  if (!isSafeExternalUrl(urlStr)) throw new BadRequestError("URL not allowed");
  const url = new URL(urlStr);
  if (url.username || url.password) throw new BadRequestError("URL not allowed");
  await resolvePublicAddresses(url.hostname);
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
    let pinned;
    try {
      pinned = (await resolvePublicAddresses(current.hostname))[0]!;
    } catch {
      return null;
    }
    try {
      const response = await pinnedHttpRequest(current, {
        method: "GET",
        timeoutMs: TIMEOUT_MS,
        maxBodyBytes: MAX_BODY_BYTES,
        pinned,
        headers: {
          "User-Agent": PREVIEW_USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = Array.isArray(response.headers.location)
          ? response.headers.location[0]
          : response.headers.location;
        if (!location) return null;
        const next = new URL(location, current);
        if (!isSafeExternalUrl(next.toString()) || next.username || next.password) return null;
        // Re-validate destination before following (blocks redirect-to-private).
        await resolvePublicAddresses(next.hostname);
        current = next;
        continue;
      }

      const contentType = String(response.headers["content-type"] ?? "");
      if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
        return null;
      }

      return new TextDecoder("utf-8", { fatal: false }).decode(response.body);
    } catch {
      return null;
    }
  }
  return null;
}

/** Probe og:image with the same DNS-pinned connect path (no ambient proxy / rebinding). */
async function assertSafeImageUrl(urlStr: string): Promise<string | null> {
  try {
    const url = await assertSafeUrl(urlStr);
    const pinned = (await resolvePublicAddresses(url.hostname))[0]!;
    const response = await pinnedHttpRequest(url, {
      method: "HEAD",
      timeoutMs: TIMEOUT_MS,
      maxBodyBytes: 1024,
      pinned,
      headers: {
        "User-Agent": PREVIEW_USER_AGENT,
        Accept: "image/*,*/*;q=0.8",
      },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = Array.isArray(response.headers.location)
        ? response.headers.location[0]
        : response.headers.location;
      if (!location) return null;
      const next = new URL(location, url);
      await assertSafeUrl(next.toString());
      return sanitizeMeta(next.toString(), 2000);
    }
    if (response.status < 200 || response.status >= 400) return null;
    return sanitizeMeta(url.toString(), 2000);
  } catch {
    return null;
  }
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
  } catch {
    return buildFailedPreview(urlStr, "That link can't be previewed.");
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
      const absolute = new URL(meta.imageUrl, url).toString();
      imageUrl = await assertSafeImageUrl(absolute);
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
