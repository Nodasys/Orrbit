import type { GifSearchResultDTO } from "@orrbit/shared";
import { gifSearchQuerySchema } from "@orrbit/shared";
import { WORKSPACE_PERMISSIONS } from "@orrbit/shared";
import { requireWorkspacePermission } from "../../lib/permissions.js";
import {
  dedupeInFlight,
  enforceGifGlobalHourlyCap,
  enforceGifUserRateLimit,
  enforceGifWorkspaceDailyCap,
  enforceGifWorkspaceHourlyCap,
  readGifCache,
  searchCacheKey,
  SEARCH_CACHE_SECONDS,
  trendingCacheKey,
  TRENDING_CACHE_SECONDS,
  writeGifCache,
} from "./gif-quota.service.js";
import { InternalGifProvider } from "./providers/internal.provider.js";
import { externalFallbackMessage, resolveGifContext } from "./providers/resolve.js";
import type { GifSearchOptions } from "./providers/types.js";

function buildSearchOptions(
  workspaceId: string,
  query: { cursor?: string; limit?: number },
  settings: { safeSearchLevel: string },
): GifSearchOptions {
  return {
    workspaceId,
    cursor: query.cursor,
    limit: query.limit,
    safeSearchLevel: settings.safeSearchLevel as GifSearchOptions["safeSearchLevel"],
  };
}

function finalizeResult(
  result: GifSearchResultDTO,
  context: Awaited<ReturnType<typeof resolveGifContext>>,
  message?: string | null,
): GifSearchResultDTO {
  return {
    ...result,
    source: context.effectiveSource,
    gifsEnabled: context.gifsEnabled,
    uploadsEnabled: context.uploadsEnabled,
    externalConfigured: context.externalConfigured,
    externalOperational: context.externalOperational,
    message: message ?? result.message,
  };
}

async function executeGifQuery(
  context: Awaited<ReturnType<typeof resolveGifContext>>,
  options: GifSearchOptions,
  mode: "search" | "trending",
  query?: string,
): Promise<GifSearchResultDTO> {
  const primary =
    mode === "search" && query
      ? await context.effectiveProvider.search(query, options)
      : await context.effectiveProvider.trending(options);

  if (context.configuredMode !== "internal" && context.effectiveSource === "internal") {
    return finalizeResult(primary, context, externalFallbackMessage(context.configuredMode));
  }

  if (
    context.configuredMode !== "internal" &&
    context.effectiveSource !== "internal" &&
    primary.gifs.length === 0
  ) {
    const fallback = new InternalGifProvider(context.settings.workspaceId);
    const library =
      mode === "search" && query
        ? await fallback.search(query, options)
        : await fallback.trending(options);
    if (library.gifs.length > 0) {
      return finalizeResult(
        library,
        context,
        "External GIF search is unavailable. Showing workspace library.",
      );
    }
  }

  return finalizeResult(primary, context);
}

async function runExternalSearch(
  userId: string,
  workspaceId: string,
  rawQuery: unknown,
  mode: "search" | "trending",
): Promise<GifSearchResultDTO> {
  const query = gifSearchQuerySchema.parse(rawQuery);
  const context = await resolveGifContext(workspaceId);

  if (!context.gifsEnabled || context.configuredMode === "disabled") {
    const options = buildSearchOptions(workspaceId, query, context.settings);
    return finalizeResult(
      await context.effectiveProvider.trending(options),
      context,
      "GIFs are disabled in this workspace",
    );
  }

  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.USE_GIFS);

  const isExternal =
    context.configuredMode === "giphy" &&
    context.externalConfigured &&
    context.effectiveSource === "giphy";

  if (isExternal) {
    await enforceGifUserRateLimit(
      workspaceId,
      userId,
      context.settings.searchLimitPerMinute,
    );
    await enforceGifWorkspaceHourlyCap(workspaceId, context.settings.hourlyRequestCap);
    await enforceGifWorkspaceDailyCap(workspaceId, context.settings.dailyRequestCap);
    await enforceGifGlobalHourlyCap();
  }

  const options = buildSearchOptions(workspaceId, query, context.settings);
  const cacheKey =
    mode === "trending"
      ? trendingCacheKey(workspaceId, context.effectiveSource, context.settings.safeSearchLevel)
      : searchCacheKey(
          workspaceId,
          context.effectiveSource,
          context.settings.safeSearchLevel,
          query.q ?? "",
          query.cursor,
        );

  const cached = isExternal ? await readGifCache<GifSearchResultDTO>(cacheKey) : null;
  if (cached) return cached;

  const trimmed = query.q?.trim();
  const factory = async () => {
    if (mode === "search" && trimmed) {
      return executeGifQuery(context, options, "search", trimmed);
    }
    return executeGifQuery(context, options, "trending");
  };

  const result = await dedupeInFlight(cacheKey, factory);
  if (isExternal) {
    await writeGifCache(
      cacheKey,
      mode === "trending" ? TRENDING_CACHE_SECONDS : SEARCH_CACHE_SECONDS,
      result,
    );
  }
  return result;
}

export function searchWorkspaceGifs(
  userId: string,
  workspaceId: string,
  rawQuery: unknown,
): Promise<GifSearchResultDTO> {
  return runExternalSearch(userId, workspaceId, rawQuery, "search");
}

export function trendingWorkspaceGifs(
  userId: string,
  workspaceId: string,
  rawQuery: unknown,
): Promise<GifSearchResultDTO> {
  return runExternalSearch(userId, workspaceId, rawQuery, "trending");
}
