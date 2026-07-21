import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  ConversationContentItemDTO,
  ConversationContentTab,
  DocumentCapabilitiesDTO,
} from "@orrbit/shared";
import { api } from "../../lib/api.js";
import { useDmStore } from "../../store/dm.js";
import { Button } from "../ui/Button.js";
import { Spinner } from "../ui/Spinner.js";
import { AttachmentRichCard } from "../media/AttachmentRichCard.js";
import { ProgressiveImage } from "../media/ProgressiveImage.js";
import { VoiceMessagePlayer, isVoiceLikeAttachment } from "../composer/VoiceMessagePlayer.js";
import { BulkSelectionToolbar } from "./BulkSelectionToolbar.js";
import { AttachmentSearchPanel } from "./AttachmentSearchPanel.js";
import { cn } from "../../lib/cn.js";

const TABS: ConversationContentTab[] = [
  "media",
  "documents",
  "links",
  "audio",
  "voice",
  "files",
];

export function ConversationContentPanel({ conversationId }: { conversationId: string }) {
  const { t } = useTranslation();
  const open = useDmStore((s) => s.contentPanelOpen);
  const setOpen = useDmStore((s) => s.setContentPanelOpen);
  const jumpToMessage = useDmStore((s) => s.jumpToMessage);
  const [tab, setTab] = useState<ConversationContentTab>("media");
  const [items, setItems] = useState<ConversationContentItemDTO[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [caps, setCaps] = useState<DocumentCapabilitiesDTO | null>(null);
  const [showSearch, setShowSearch] = useState(false);

  useEffect(() => {
    void api.getDocumentCapabilities().then((r) => setCaps(r.capabilities)).catch(() => null);
  }, []);

  const loadMore = useCallback(async () => {
    if (!open || !cursor) return;
    setLoading(true);
    try {
      const page = await api.listConversationContent(conversationId, {
        tab,
        cursor,
        limit: 40,
      });
      setItems((prev) => [...prev, ...page.items]);
      setCursor(page.nextCursor);
    } finally {
      setLoading(false);
    }
  }, [conversationId, cursor, open, tab]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setItems([]);
    setCursor(null);
    setSelected(new Set());
    setLoading(true);
    void api
      .listConversationContent(conversationId, { tab, limit: 40 })
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setCursor(page.nextCursor);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, conversationId, open]);

  if (!open) return null;

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="flex max-h-[55vh] flex-col border-b border-border bg-bg-raised md:max-h-none">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <p className="text-xs font-semibold text-content">
          {t("discovery.contentTitle", { defaultValue: "Shared content" })}
        </p>
        <div className="flex items-center gap-1">
          {caps?.documentSearchEnabled && (
            <Button size="sm" variant="ghost" onClick={() => setShowSearch((v) => !v)}>
              {t("discovery.search", { defaultValue: "Search" })}
            </Button>
          )}
          {caps?.bulkDownloadEnabled && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setSelectMode((v) => !v);
                setSelected(new Set());
              }}
            >
              {selectMode
                ? t("common.cancel", { defaultValue: "Cancel" })
                : t("discovery.select", { defaultValue: "Select" })}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
            {t("common.close", { defaultValue: "Close" })}
          </Button>
        </div>
      </div>

      {showSearch && (
        <AttachmentSearchPanel
          conversationId={conversationId}
          onNavigate={(messageId) => void jumpToMessage(conversationId, messageId)}
        />
      )}

      <div className="flex gap-1 overflow-x-auto px-2 py-2" role="tablist">
        {TABS.map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={tab === item}
            className={cn(
              "shrink-0 rounded-md px-2 py-1 text-[11px]",
              tab === item
                ? "bg-brand text-brand-fg"
                : "text-content-faint hover:bg-bg-hover hover:text-content",
            )}
            onClick={() => setTab(item)}
          >
            {t(`discovery.tab.${item}`, { defaultValue: item })}
          </button>
        ))}
      </div>

      {selectMode && (
        <BulkSelectionToolbar
          conversationId={conversationId}
          selectedIds={[...selected]}
          items={items}
          onClear={() => {
            setSelected(new Set());
            setSelectMode(false);
          }}
        />
      )}

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pb-3">
        {loading && items.length === 0 && <Spinner />}
        {!loading && items.length === 0 && (
          <p className="text-[11px] text-content-faint">
            {t("discovery.emptyTab", { defaultValue: "Nothing here yet" })}
          </p>
        )}

        {tab === "media" && (
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {items.map((item) =>
              item.attachment ? (
                <button
                  key={`${item.messageId}-${item.attachmentId}`}
                  type="button"
                  className="relative overflow-hidden rounded-md"
                  onClick={() => {
                    if (selectMode && item.attachmentId) toggle(item.attachmentId);
                    else void jumpToMessage(conversationId, item.messageId);
                  }}
                >
                  {selectMode && item.attachmentId && (
                    <span className="absolute left-1 top-1 z-10">
                      <input
                        type="checkbox"
                        checked={selected.has(item.attachmentId)}
                        readOnly
                      />
                    </span>
                  )}
                  <ProgressiveImage attachment={item.attachment} />
                </button>
              ) : null,
            )}
          </div>
        )}

        {tab !== "media" &&
          items.map((item) => (
            <div key={`${item.messageId}-${item.attachmentId ?? item.url}`}>
              {item.mediaCategory === "link" ? (
                <button
                  type="button"
                  className="w-full rounded-md border border-border bg-bg-panel px-3 py-2 text-left"
                  onClick={() => void jumpToMessage(conversationId, item.messageId)}
                >
                  <p className="truncate text-xs font-medium text-brand">{item.domain ?? item.url}</p>
                  <p className="truncate text-[11px] text-content-faint">{item.url}</p>
                  <p className="mt-0.5 text-[10px] text-content-faint">
                    {item.senderName} · {new Date(item.createdAt).toLocaleDateString()}
                  </p>
                </button>
              ) : item.attachment && isVoiceLikeAttachment(item.attachment) ? (
                <div className="space-y-1">
                  <VoiceMessagePlayer attachment={item.attachment} />
                  <button
                    type="button"
                    className="text-[10px] text-content-faint hover:text-content"
                    onClick={() => void jumpToMessage(conversationId, item.messageId)}
                  >
                    {t("discovery.jumpToMessage", { defaultValue: "Jump to message" })}
                  </button>
                </div>
              ) : item.attachment ? (
                <div className="space-y-1">
                  <AttachmentRichCard
                    attachment={item.attachment}
                    selected={item.attachmentId ? selected.has(item.attachmentId) : false}
                    onToggleSelect={
                      selectMode && item.attachmentId
                        ? () => toggle(item.attachmentId!)
                        : undefined
                    }
                  />
                  <button
                    type="button"
                    className="text-[10px] text-content-faint hover:text-content"
                    onClick={() => void jumpToMessage(conversationId, item.messageId)}
                  >
                    {t("discovery.jumpToMessage", { defaultValue: "Jump to message" })}
                  </button>
                </div>
              ) : null}
            </div>
          ))}

        {cursor && (
          <Button size="sm" variant="ghost" disabled={loading} onClick={() => void loadMore()}>
            {t("common.loadMore", { defaultValue: "Load more" })}
          </Button>
        )}
      </div>
    </div>
  );
}
