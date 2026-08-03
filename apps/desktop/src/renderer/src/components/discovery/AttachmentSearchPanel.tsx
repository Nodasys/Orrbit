import type { AttachmentSearchFilter, AttachmentSearchHitDTO } from "@orrbit/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api.js";
import { Button } from "../ui/Button.js";
import { Spinner } from "../ui/Spinner.js";

const FILTERS: AttachmentSearchFilter[] = [
  "all",
  "documents",
  "images",
  "videos",
  "audio",
  "pdf",
  "archives",
];

export function AttachmentSearchPanel({
  conversationId,
  onNavigate,
}: {
  conversationId?: string;
  onNavigate: (messageId: string) => void;
}) {
  const { t } = useTranslation();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<AttachmentSearchFilter>("all");
  const [hits, setHits] = useState<AttachmentSearchHitDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [indexing, setIndexing] = useState(false);
  const [searched, setSearched] = useState(false);

  const run = async () => {
    if (!q.trim()) return;
    setLoading(true);
    setSearched(true);
    try {
      const res = await api.searchAttachments({
        q: q.trim(),
        filter,
        conversationId,
        limit: 30,
      });
      setHits(res.hits);
      setIndexing(res.indexingInProgress);
    } catch {
      setHits([]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="border-b border-border px-3 py-2">
      <div className="flex gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void run();
          }}
          placeholder={t("discovery.searchPlaceholder", {
            defaultValue: "Search in files…",
          })}
          className="min-w-0 flex-1 rounded-md border border-border bg-bg-panel px-2 py-1 text-xs text-content"
          aria-label={t("discovery.search", { defaultValue: "Search" })}
        />
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value as AttachmentSearchFilter)}
          className="rounded-md border border-border bg-bg-panel px-1 text-[11px] text-content"
          aria-label={t("discovery.filterLabel", { defaultValue: "Filter" })}
        >
          {FILTERS.map((f) => (
            <option key={f} value={f}>
              {t(`discovery.filter.${f}`, { defaultValue: f })}
            </option>
          ))}
        </select>
        <Button size="sm" onClick={() => void run()} disabled={loading}>
          {t("discovery.search", { defaultValue: "Search" })}
        </Button>
      </div>
      {loading && <Spinner />}
      {indexing && (
        <p className="mt-1 text-[10px] text-content-faint">
          {t("discovery.indexingHint", {
            defaultValue: "Some files are still being indexed",
          })}
        </p>
      )}
      {searched && !loading && hits.length === 0 && (
        <p className="mt-2 text-[11px] text-content-faint">
          {t("discovery.noResults", { defaultValue: "No matching files" })}
        </p>
      )}
      <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
        {hits.map((hit, index) => (
          <li key={`${hit.attachmentId}-${index}`}>
            <button
              type="button"
              className="w-full rounded px-2 py-1.5 text-left hover:bg-bg-hover"
              onClick={() => {
                if (hit.messageId) onNavigate(hit.messageId);
              }}
              disabled={!hit.messageId}
            >
              <p className="truncate text-[12px] font-medium text-content">
                {hit.filename ?? t("discovery.untitled", { defaultValue: "Attachment" })}
              </p>
              <p className="truncate text-[11px] text-content-muted">{hit.highlight}</p>
              {(hit.locationLabel || hit.locationRef != null) && (
                <p className="text-[10px] text-content-faint">
                  {hit.locationLabel ?? ""}
                  {hit.locationRef != null ? ` · #${hit.locationRef}` : ""}
                </p>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
