import { useEffect, useState } from "react";
import { api } from "../../lib/api.js";

const urlCache = new Map<string, string>();

export function useAuthenticatedMediaUrl(
  attachmentId: string | undefined,
  variant: string,
  enabled = true,
): { url: string | null; loading: boolean; error: string | null } {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!attachmentId || !enabled) {
      setUrl(null);
      return;
    }
    const key = `${attachmentId}:${variant}`;
    const cached = urlCache.get(key);
    if (cached) {
      setUrl(cached);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    void api
      .fetchMediaBlob(attachmentId, variant)
      .then((blob) => {
        if (cancelled) return;
        const objectUrl = URL.createObjectURL(blob);
        urlCache.set(key, objectUrl);
        setUrl(objectUrl);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load media");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [attachmentId, variant, enabled]);

  return { url, loading, error };
}
