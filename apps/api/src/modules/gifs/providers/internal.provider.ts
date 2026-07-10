import { env } from "../../../config/env.js";
import { prisma } from "../../../lib/prisma.js";
import {
  emptyGifResult,
  type GifProvider,
  type GifSearchOptions,
  type NormalizedGif,
  wrapNormalizedResults,
} from "./types.js";

export function libraryFileUrl(workspaceId: string, gifId: string): string {
  return `${env.PUBLIC_BASE_URL}/api/workspaces/${workspaceId}/gifs/${gifId}/file`;
}

function mapLibraryItem(
  workspaceId: string,
  item: {
    id: string;
    title: string | null;
    width: number | null;
    height: number | null;
  },
): NormalizedGif {
  const fileUrl = libraryFileUrl(workspaceId, item.id);
  return {
    provider: "internal",
    providerId: item.id,
    internalGifId: item.id,
    title: item.title,
    mediaUrl: fileUrl,
    previewUrl: fileUrl,
    width: item.width,
    height: item.height,
  };
}

export class InternalGifProvider implements GifProvider {
  readonly name = "internal" as const;

  constructor(private readonly workspaceId: string) {}

  private async queryLibrary(
    options: GifSearchOptions,
    where: Record<string, unknown>,
  ) {
    const limit = options.limit ?? 24;
    const rows = await prisma.workspaceGif.findMany({
      where: {
        workspaceId: this.workspaceId,
        deletedAt: null,
        isApproved: true,
        ...where,
      },
      orderBy: [{ useCount: "desc" }, { createdAt: "desc" }],
      take: limit + 1,
      ...(options.cursor
        ? {
            cursor: { id: options.cursor },
            skip: 1,
          }
        : {}),
      select: {
        id: true,
        title: true,
        width: true,
        height: true,
      },
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    return wrapNormalizedResults(
      page.map((item) => mapLibraryItem(this.workspaceId, item)),
      hasMore ? page[page.length - 1]?.id ?? null : null,
      "internal",
      {
        gifsEnabled: true,
        uploadsEnabled: true,
        externalConfigured: false,
        externalOperational: false,
        message: page.length === 0 ? "No GIFs in the workspace library yet" : null,
      },
    );
  }

  search(query: string, options: GifSearchOptions) {
    const trimmed = query.trim();
    if (!trimmed) return this.trending(options);
    return this.queryLibrary(options, {
      OR: [
        { title: { contains: trimmed, mode: "insensitive" } },
        { tags: { has: trimmed.toLowerCase() } },
      ],
    });
  }

  trending(options: GifSearchOptions) {
    return this.queryLibrary(options, {});
  }

  async getById(id: string): Promise<NormalizedGif | null> {
    const item = await prisma.workspaceGif.findFirst({
      where: { id, workspaceId: this.workspaceId, deletedAt: null, isApproved: true },
      select: { id: true, title: true, width: true, height: true },
    });
    return item ? mapLibraryItem(this.workspaceId, item) : null;
  }

  healthCheck() {
    return Promise.resolve({ available: true });
  }
}

export class DisabledGifProvider implements GifProvider {
  readonly name = "disabled" as const;

  search() {
    return Promise.resolve(
      emptyGifResult("disabled", {
        gifsEnabled: false,
        uploadsEnabled: false,
        externalConfigured: false,
        externalOperational: false,
        message: "GIFs are disabled in this workspace",
      }),
    );
  }

  trending() {
    return this.search();
  }

  getById() {
    return Promise.resolve(null);
  }

  healthCheck() {
    return Promise.resolve({ available: false, reason: "disabled" });
  }
}
