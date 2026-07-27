import { useEffect, useState } from "react";
import { api } from "../../lib/api.js";

const MAX_CACHED_URLS = 64;
const urlCache = new Map<string, string>();

function rememberUrl(key: string, objectUrl: string): void {
  if (urlCache.has(key)) {
    const previous = urlCache.get(key);
    if (previous && previous !== objectUrl) URL.revokeObjectURL(previous);
    urlCache.delete(key);
  }
  urlCache.set(key, objectUrl);
  while (urlCache.size > MAX_CACHED_URLS) {
    const oldest = urlCache.keys().next().value as string | undefined;
    if (!oldest) break;
    const stale = urlCache.get(oldest);
    if (stale) URL.revokeObjectURL(stale);
    urlCache.delete(oldest);
  }
}

export function useAuthenticatedMediaUrl(
  attachmentId: string | undefined,
  variant: string,
  enabled = true,
): { url: string | null; loading: boolean; error: string | null } {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!attachmentId) {
      setUrl(null);
      setLoading(false);
      return;
    }
    const key = `${attachmentId}:${variant}`;
    const cached = urlCache.get(key);
    if (cached) {
      // Refresh LRU order.
      urlCache.delete(key);
      urlCache.set(key, cached);
      setUrl(cached);
      return;
    }
    if (!enabled) {
      setUrl(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void api
      .fetchMediaBlob(attachmentId, variant, "visible", controller.signal)
      .then((blob) => {
        if (cancelled) return;
        const objectUrl = URL.createObjectURL(blob);
        rememberUrl(key, objectUrl);
        setUrl(objectUrl);
      })
      .catch((err) => {
        if (!cancelled && !controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Failed to load media");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [attachmentId, variant, enabled]);

  return { url, loading, error };
}

/** Dev diagnostics helper. */
export function getAuthenticatedMediaUrlCacheSize(): number {
  return urlCache.size;
}
