import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ChannelPinnedMessageDTO, ChannelSavedMessageDTO } from "@orrbit/shared";
import { api } from "../../lib/api.js";
import { useChatStore } from "../../store/chat.js";
import { useMessageUiStore } from "../../store/messageUi.js";
import { Button } from "../ui/Button.js";
import { Spinner } from "../ui/Spinner.js";

export function ChannelPinnedPanel({ channelId }: { channelId: string }) {
  const { t } = useTranslation();
  const open = useChatStore((s) => s.pinnedPanelOpen);
  const setOpen = useChatStore((s) => s.setPinnedPanelOpen);
  const jumpToMessage = useChatStore((s) => s.jumpToMessage);
  const setHighlightMessageId = useMessageUiStore((s) => s.setHighlightMessageId);
  const [pins, setPins] = useState<ChannelPinnedMessageDTO[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    void api
      .listChannelPins(channelId)
      .then((res) => setPins(res.pins))
      .finally(() => setLoading(false));
  }, [open, channelId]);

  if (!open) return null;

  return (
    <div className="border-b border-border bg-bg-raised px-3 py-2">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-semibold text-content">{t("message.pinnedMessages")}</p>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          {t("common.close", { defaultValue: "Close" })}
        </Button>
      </div>
      {loading && <Spinner />}
      {!loading && pins.length === 0 && (
        <p className="text-[11px] text-content-faint">{t("message.noPins")}</p>
      )}
      <ul className="max-h-40 space-y-1 overflow-y-auto">
        {pins.map((pin) => (
          <li key={pin.id}>
            <button
              type="button"
              className="w-full truncate rounded px-2 py-1 text-left text-[12px] text-content-muted hover:bg-bg-hover"
              onClick={() => {
                void jumpToMessage(channelId, pin.messageId);
                setHighlightMessageId(pin.messageId);
                window.setTimeout(() => setHighlightMessageId(null), 1800);
              }}
            >
              {pin.preview}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ChannelFavoritesPanel() {
  const { t } = useTranslation();
  const open = useChatStore((s) => s.favoritesPanelOpen);
  const setOpen = useChatStore((s) => s.setFavoritesPanelOpen);
  const jumpToMessage = useChatStore((s) => s.jumpToMessage);
  const setHighlightMessageId = useMessageUiStore((s) => s.setHighlightMessageId);
  const [saved, setSaved] = useState<ChannelSavedMessageDTO[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    void api
      .listSavedChannelMessages()
      .then((res) => setSaved(res.saved))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  return (
    <div className="border-b border-border bg-bg-raised px-3 py-2">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-semibold text-content">{t("message.favorites")}</p>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          {t("common.close", { defaultValue: "Close" })}
        </Button>
      </div>
      {loading && <Spinner />}
      {!loading && saved.length === 0 && (
        <p className="text-[11px] text-content-faint">{t("message.noFavorites")}</p>
      )}
      <ul className="max-h-40 space-y-1 overflow-y-auto">
        {saved.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className="w-full truncate rounded px-2 py-1 text-left text-[12px] text-content-muted hover:bg-bg-hover"
              onClick={() => {
                void jumpToMessage(item.channelId, item.messageId);
                setHighlightMessageId(item.messageId);
                window.setTimeout(() => setHighlightMessageId(null), 1800);
              }}
            >
              {item.unavailable ? t("message.originalUnavailable") : item.preview}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
