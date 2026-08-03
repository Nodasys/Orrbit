import type {
  GifItemDTO,
  GifProviderMode,
  GifSafeSearchLevel,
  GifSearchResultDTO,
} from "@orrbit/shared";

export interface GifSearchOptions {
  workspaceId: string;
  cursor?: string;
  limit?: number;
  safeSearchLevel?: GifSafeSearchLevel;
}

export interface GifProviderHealth {
  available: boolean;
  reason?: string;
}

export interface NormalizedGif {
  provider: "internal" | "giphy" | "custom";
  providerId: string;
  internalGifId?: string | null;
  title: string | null;
  previewUrl: string;
  mediaUrl: string;
  width: number | null;
  height: number | null;
  attribution?: { label: string; url?: string };
}

export interface GifProvider {
  readonly name: GifProviderMode;
  search(query: string, options: GifSearchOptions): Promise<GifSearchResultDTO>;
  trending(options: GifSearchOptions): Promise<GifSearchResultDTO>;
  getById(id: string, options: GifSearchOptions): Promise<NormalizedGif | null>;
  healthCheck(): Promise<GifProviderHealth>;
}

export function toGifItemDTO(gif: NormalizedGif): GifItemDTO {
  return {
    provider: gif.provider,
    providerGifId: gif.providerId,
    internalGifId: gif.internalGifId ?? null,
    title: gif.title,
    originalUrl: gif.mediaUrl,
    previewUrl: gif.previewUrl,
    width: gif.width,
    height: gif.height,
    attribution: gif.attribution ?? null,
  };
}

export function emptyGifResult(
  source: GifProviderMode,
  options: {
    gifsEnabled: boolean;
    uploadsEnabled: boolean;
    externalConfigured: boolean;
    externalOperational?: boolean;
    message?: string | null;
  },
): GifSearchResultDTO {
  return {
    gifs: [],
    nextCursor: null,
    source,
    gifsEnabled: options.gifsEnabled,
    uploadsEnabled: options.uploadsEnabled,
    externalConfigured: options.externalConfigured,
    externalOperational: options.externalOperational ?? false,
    message: options.message ?? null,
  };
}

export function wrapNormalizedResults(
  gifs: NormalizedGif[],
  nextCursor: string | null,
  source: GifProviderMode,
  meta: {
    gifsEnabled: boolean;
    uploadsEnabled: boolean;
    externalConfigured: boolean;
    externalOperational: boolean;
    message?: string | null;
  },
): GifSearchResultDTO {
  return {
    gifs: gifs.map(toGifItemDTO),
    nextCursor,
    source,
    gifsEnabled: meta.gifsEnabled,
    uploadsEnabled: meta.uploadsEnabled,
    externalConfigured: meta.externalConfigured,
    externalOperational: meta.externalOperational,
    message: meta.message ?? null,
  };
}
