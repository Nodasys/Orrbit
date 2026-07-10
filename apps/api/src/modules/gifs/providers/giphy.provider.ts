import type { GifSafeSearchLevel } from "@orrbit/shared";
import {
  getCircuitState,
  recordProviderFailure,
  recordProviderSuccess,
} from "../gif-quota.service.js";
import {
  emptyGifResult,
  type GifProvider,
  type GifSearchOptions,
  type NormalizedGif,
  wrapNormalizedResults,
} from "./types.js";

function giphyRating(level: GifSafeSearchLevel): string {
  switch (level) {
    case "strict":
      return "pg";
    case "moderate":
      return "pg-13";
    default:
      return "g";
  }
}

function mapGiphyItem(item: Record<string, unknown>): NormalizedGif | null {
  const id = String(item.id ?? "");
  const images = item.images as Record<string, { url?: string; width?: string; height?: string }> | undefined;
  const original = images?.original ?? images?.downsized;
  const preview = images?.fixed_width_downsampled ?? images?.preview_gif ?? original;
  if (!id || !original?.url || !preview?.url) return null;
  if (!original.url.startsWith("https://") || !preview.url.startsWith("https://")) return null;
  return {
    provider: "giphy",
    providerId: id,
    title: typeof item.title === "string" ? item.title : null,
    mediaUrl: original.url,
    previewUrl: preview.url,
    width: original.width ? Number(original.width) : null,
    height: original.height ? Number(original.height) : null,
    attribution: { label: "GIPHY", url: "https://giphy.com" },
  };
}

export class GiphyGifProvider implements GifProvider {
  readonly name = "giphy" as const;

  constructor(
    private readonly apiKey: string,
    private readonly safeSearchLevel: GifSafeSearchLevel = "workplace",
  ) {}

  private async request(path: string, params: Record<string, string>) {
    const circuit = await getCircuitState("giphy");
    if (circuit === "open") {
      return emptyGifResult("giphy", {
        gifsEnabled: true,
        uploadsEnabled: true,
        externalConfigured: true,
        externalOperational: false,
        message: "Provider temporarily unavailable",
      });
    }

    const url = new URL(`https://api.giphy.com/v1/gifs/${path}`);
    url.searchParams.set("api_key", this.apiKey);
    url.searchParams.set("rating", giphyRating(this.safeSearchLevel));
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

    const response = await fetch(url, { headers: { Accept: "application/json" } });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        await recordProviderFailure("giphy");
        return emptyGifResult("giphy", {
          gifsEnabled: true,
          uploadsEnabled: true,
          externalConfigured: true,
          externalOperational: false,
          message: "Invalid GIPHY credentials",
        });
      }
      if (response.status === 429) await recordProviderFailure("giphy");
      return emptyGifResult("giphy", {
        gifsEnabled: true,
        uploadsEnabled: true,
        externalConfigured: true,
        externalOperational: false,
        message: "GIPHY is temporarily unavailable",
      });
    }

    await recordProviderSuccess("giphy");
    const payload = (await response.json()) as {
      data?: Array<Record<string, unknown>>;
      pagination?: { offset?: number; count?: number; total_count?: number };
    };
    const gifs = (payload.data ?? [])
      .map((item) => mapGiphyItem(item))
      .filter((item): item is NormalizedGif => item !== null);

    const offset = payload.pagination?.offset ?? 0;
    const count = payload.pagination?.count ?? gifs.length;
    const total = payload.pagination?.total_count ?? 0;
    const nextOffset = offset + count;
    const nextCursor = nextOffset < total ? String(nextOffset) : null;

    return wrapNormalizedResults(gifs, nextCursor, "giphy", {
      gifsEnabled: true,
      uploadsEnabled: true,
      externalConfigured: true,
      externalOperational: true,
      message: null,
    });
  }

  search(query: string, options: GifSearchOptions) {
    const limit = options.limit ?? 24;
    const offset = options.cursor ? Number(options.cursor) : 0;
    return this.request("search", {
      q: query,
      limit: String(limit),
      offset: String(Number.isFinite(offset) ? offset : 0),
    });
  }

  trending(options: GifSearchOptions) {
    const limit = options.limit ?? 24;
    const offset = options.cursor ? Number(options.cursor) : 0;
    return this.request("trending", {
      limit: String(limit),
      offset: String(Number.isFinite(offset) ? offset : 0),
    });
  }

  async getById(id: string): Promise<NormalizedGif | null> {
    const url = new URL(`https://api.giphy.com/v1/gifs/${id}`);
    url.searchParams.set("api_key", this.apiKey);
    const response = await fetch(url, { headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    const payload = (await response.json()) as { data?: Record<string, unknown> };
    return payload.data ? mapGiphyItem(payload.data) : null;
  }

  async healthCheck() {
    const url = new URL("https://api.giphy.com/v1/gifs/trending");
    url.searchParams.set("api_key", this.apiKey);
    url.searchParams.set("limit", "1");
    const response = await fetch(url, { headers: { Accept: "application/json" } });
    if (response.status === 401 || response.status === 403) {
      return { available: false, reason: "invalid_credentials" };
    }
    return response.ok
      ? { available: true }
      : { available: false, reason: "GIPHY request failed" };
  }
}
