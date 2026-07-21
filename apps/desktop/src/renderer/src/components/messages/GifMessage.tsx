import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { GifEmbedDTO, GifItemDTO, WorkspaceGifSettingsDTO } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { fieldClass } from "../../lib/fieldStyles.js";
import { useInViewport } from "../../hooks/useInViewport.js";
import {
  selectAllowsMediaPlayback,
  useAppActivityStore,
} from "../../store/app-activity.js";

function isInternalApiUrl(url: string): boolean {
  return url.includes("/gifs/") && url.endsWith("/file");
}

function AuthedGifImage({
  src,
  alt,
  className,
  style,
}: {
  src: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
}) {
  const [resolved, setResolved] = useState<string | null>(isInternalApiUrl(src) ? null : src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isInternalApiUrl(src)) {
      setResolved(src);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    void api
      .fetchAuthenticatedBlobUrl(src)
      .then((url) => {
        if (!active) return;
        objectUrl = url;
        setResolved(url);
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (failed || !resolved) {
    return <div className={cn(className, "bg-bg-panel")} />;
  }

  return (
    <img
      src={resolved}
      alt={alt}
      className={className}
      style={style}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

interface GifMessageProps {
  gif: GifEmbedDTO;
  autoplay?: boolean;
}

export function GifMessage({ gif, autoplay = true }: GifMessageProps) {
  const [rootRef, inView] = useInViewport<HTMLDivElement>();
  const allowsPlayback = useAppActivityStore(selectAllowsMediaPlayback);
  const maxWidth = 320;
  const ratio = gif.width && gif.height ? gif.height / gif.width : 0.75;
  const width = Math.min(gif.width ?? maxWidth, maxWidth);
  const height = Math.round(width * ratio);
  // Honor user autoplay prefs when focused + visible; otherwise static preview.
  const animate = autoplay && allowsPlayback && inView;
  const src = animate ? gif.originalUrl : gif.previewUrl;

  return (
    <div
      ref={rootRef}
      className="mt-1 inline-block max-w-full overflow-hidden rounded-md border border-border bg-bg-raised"
    >
      <AuthedGifImage
        src={src}
        alt={gif.title ?? "GIF"}
        className="block max-h-80 max-w-full object-contain"
        style={{ width, height, maxWidth: "100%", maxHeight: "20rem" }}
      />
      {gif.title && <p className="px-2 py-1 text-[11px] text-content-faint">{gif.title}</p>}
      {gif.attribution && (
        <p className="px-2 pb-1 text-[10px] text-content-faint">
          {gif.attribution.url ? (
            <a href={gif.attribution.url} target="_blank" rel="noreferrer">
              {gif.attribution.label}
            </a>
          ) : (
            gif.attribution.label
          )}
        </p>
      )}
    </div>
  );
}

type GifTab = "workspace" | "trending" | "search" | "recent" | "favorites";

interface GifPickerProps {
  open: boolean;
  workspaceId: string;
  settings: WorkspaceGifSettingsDTO | null;
  onClose: () => void;
  onSelect: (gif: GifItemDTO) => void;
}

export function GifPicker({ open, workspaceId, settings, onClose, onSelect }: GifPickerProps) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<GifTab>("workspace");
  const [query, setQuery] = useState("");
  const [gifs, setGifs] = useState<GifItemDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestId = useRef(0);

  const gifsEnabled = settings?.gifsEnabled ?? true;
  const externalOperational = settings?.provider === "giphy" && settings.externalApiKeyConfigured;
  const uploadsEnabled = settings?.uploadsEnabled ?? true;

  const tabs = useMemo(() => {
    const list: GifTab[] = ["workspace", "recent", "favorites"];
    if (externalOperational) list.splice(1, 0, "trending", "search");
    return list;
  }, [externalOperational]);

  useEffect(() => {
    if (!open || !gifsEnabled) return;
    const current = ++requestId.current;
    setLoading(true);
    setError(null);
    setMessage(null);

    const run = async () => {
      try {
        if (tab === "workspace") {
          const result = await api.listWorkspaceGifs(workspaceId, {
            q: query || undefined,
            limit: 24,
          });
          if (current !== requestId.current) return;
          setGifs(
            result.items.map((item) => ({
              provider: "internal",
              providerGifId: item.id,
              internalGifId: item.id,
              title: item.title,
              originalUrl: item.originalUrl,
              previewUrl: item.previewUrl,
              width: item.width,
              height: item.height,
            })),
          );
          if (result.items.length === 0) setMessage(t("gif.emptyWorkspace"));
          return;
        }
        if (tab === "trending") {
          const result = await api.trendingGifs(workspaceId, { limit: 24 });
          if (current !== requestId.current) return;
          setGifs(result.gifs);
          setMessage(result.message);
          return;
        }
        if (tab === "search") {
          if (query.trim().length < 2) {
            setGifs([]);
            setMessage(t("gif.searchMinLength"));
            return;
          }
          const result = await api.searchGifs(workspaceId, { q: query.trim(), limit: 24 });
          if (current !== requestId.current) return;
          setGifs(result.gifs);
          setMessage(result.message);
          return;
        }
        if (tab === "recent") {
          const result = await api.listRecentGifs(workspaceId);
          if (current !== requestId.current) return;
          setGifs(result.recent.map((row) => row.gif));
          if (result.recent.length === 0) setMessage(t("gif.emptyRecent"));
          return;
        }
        const result = await api.listGifFavorites(workspaceId);
        if (current !== requestId.current) return;
        setGifs(result.favorites.map((row) => row.gif));
        if (result.favorites.length === 0) setMessage(t("gif.emptyFavorites"));
      } catch {
        if (current !== requestId.current) return;
        setError(t("gif.loadFailed"));
        setGifs([]);
      } finally {
        if (current === requestId.current) setLoading(false);
      }
    };

    if (tab === "search") {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(() => void run(), 500);
      return () => {
        if (searchTimer.current) clearTimeout(searchTimer.current);
      };
    }

    void run();
    return () => {
      requestId.current += 1;
    };
  }, [open, tab, query, workspaceId, gifsEnabled, t]);

  const onUpload = async (file: File) => {
    if (!uploadsEnabled) return;
    setLoading(true);
    setError(null);
    try {
      const result = await api.uploadWorkspaceGif(workspaceId, file);
      const gif: GifItemDTO = {
        provider: "internal",
        providerGifId: result.item.id,
        internalGifId: result.item.id,
        title: result.item.title,
        originalUrl: result.item.originalUrl,
        previewUrl: result.item.previewUrl,
        width: result.item.width,
        height: result.item.height,
      };
      onSelect(gif);
      onClose();
    } catch {
      setError(t("gif.uploadFailed"));
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-end justify-center bg-overlay/40 p-4 sm:items-center"
      onMouseDown={onClose}
    >
      <div
        className="flex h-[min(560px,82vh)] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-border bg-bg shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          {tabs.map((item) => (
            <button
              key={item}
              type="button"
              className={cn("rounded px-2 py-1 text-xs", tab === item && "bg-bg-hover")}
              onClick={() => setTab(item)}
            >
              {t(`gif.tab.${item}`)}
            </button>
          ))}
          {uploadsEnabled && (
            <label className="ml-auto cursor-pointer rounded border border-border px-2 py-1 text-xs hover:bg-bg-hover">
              {t("gif.upload")}
              <input
                type="file"
                accept="image/gif,image/webp"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void onUpload(file);
                  event.currentTarget.value = "";
                }}
              />
            </label>
          )}
        </div>

        {tab === "search" && (
          <div className="border-b border-border p-3">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("gif.searchPlaceholder")}
              className={cn(fieldClass, "h-8 w-full text-xs")}
            />
          </div>
        )}

        {tab === "workspace" && (
          <div className="border-b border-border p-3">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("gif.workspaceSearchPlaceholder")}
              className={cn(fieldClass, "h-8 w-full text-xs")}
            />
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {!gifsEnabled && (
            <p className="px-2 py-6 text-sm text-content-muted">{t("gif.disabled")}</p>
          )}
          {loading && <p className="px-2 py-6 text-sm text-content-muted">{t("common.loading")}</p>}
          {error && <p className="px-2 py-6 text-sm text-danger">{error}</p>}
          {!loading && !error && message && (
            <p className="px-2 py-3 text-xs text-content-muted">{message}</p>
          )}
          {!externalOperational && tab === "trending" && (
            <p className="px-2 py-3 text-xs text-content-muted">{t("gif.noExternalProvider")}</p>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {gifs.map((gif) => (
              <button
                key={`${gif.provider}-${gif.internalGifId ?? gif.providerGifId}`}
                type="button"
                onClick={() => {
                  onSelect(gif);
                  onClose();
                }}
                className="overflow-hidden rounded-md border border-border bg-bg-panel hover:border-brand"
              >
                <AuthedGifImage
                  src={gif.previewUrl}
                  alt={gif.title ?? "GIF"}
                  className="aspect-square w-full object-cover"
                />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
