import { useEffect, useMemo, useState } from "react";
import { extractUrls, type LinkPreviewDTO } from "@orrbit/shared";
import { api } from "../../lib/api.js";
import { LinkPreviewCard } from "./LinkPreviewCard.js";

const previewCache = new Map<string, LinkPreviewDTO>();
const failedUrls = new Set<string>();

interface MessageLinkPreviewsProps {
  messageId: string;
  content: string;
  previews?: LinkPreviewDTO[];
  enabled: boolean;
}

export function MessageLinkPreviews({
  messageId,
  content,
  previews = [],
  enabled,
}: MessageLinkPreviewsProps) {
  const [hidden, setHidden] = useState(false);
  const [loaded, setLoaded] = useState<LinkPreviewDTO[]>(previews);
  const [loading, setLoading] = useState(false);

  const urls = useMemo(() => extractUrls(content, 2), [content]);

  useEffect(() => {
    setLoaded(previews);
  }, [previews, messageId]);

  useEffect(() => {
    if (!enabled || hidden || urls.length === 0) return;
    const missing = urls.filter(
      (url) =>
        !failedUrls.has(url) &&
        !loaded.some((preview) => preview.url === url && preview.status === "ready"),
    );
    if (missing.length === 0) return;

    let cancelled = false;
    setLoading(true);
    void (async () => {
      const fetched: LinkPreviewDTO[] = [];
      for (const url of missing) {
        const cached = previewCache.get(url);
        if (cached) {
          fetched.push(cached);
          continue;
        }
        try {
          const preview = await api.fetchLinkPreview(url);
          if (preview.status === "ready") {
            previewCache.set(url, preview);
            fetched.push(preview);
          } else {
            failedUrls.add(url);
          }
        } catch {
          failedUrls.add(url);
        }
      }
      if (!cancelled && fetched.length > 0) {
        setLoaded((current) => {
          const seen = new Set(current.map((item) => item.id));
          return [...current, ...fetched.filter((item) => !seen.has(item.id))];
        });
      }
      if (!cancelled) setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, hidden, urls, loaded]);

  if (!enabled || hidden) return null;

  const ready = loaded.filter((preview) => preview.status === "ready").slice(0, 2);
  if (ready.length === 0 && !loading) return null;

  return (
    <div className="mt-1 space-y-1">
      {loading && ready.length === 0 && (
        <div className="h-16 max-w-md animate-pulse rounded-md border border-border bg-bg-panel" />
      )}
      {ready.map((preview) => (
        <LinkPreviewCard
          key={preview.id}
          preview={preview}
          onHide={() => setHidden(true)}
        />
      ))}
    </div>
  );
}
