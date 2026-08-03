import type { DmPinnedMessageDTO, DmSavedMessageDTO } from "@orrbit/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api.js";
import { useDmStore } from "../../store/dm.js";
import { Button } from "../ui/Button.js";
import { Spinner } from "../ui/Spinner.js";

export function DmPinnedPanel({ conversationId }: { conversationId: string }) {
  const { t } = useTranslation();
  const open = useDmStore((s) => s.pinnedPanelOpen);
  const setOpen = useDmStore((s) => s.setPinnedPanelOpen);
  const jumpToMessage = useDmStore((s) => s.jumpToMessage);
  const [pins, setPins] = useState<DmPinnedMessageDTO[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    void api
      .listDmPins(conversationId)
      .then((res) => setPins(res.pins))
      .finally(() => setLoading(false));
  }, [open, conversationId]);

  if (!open) return null;

  return (
    <div className="border-b border-border bg-bg-raised px-3 py-2">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-semibold text-content">{t("dm.pinnedMessages")}</p>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          {t("common.close", { defaultValue: "Close" })}
        </Button>
      </div>
      {loading && <Spinner />}
      {!loading && pins.length === 0 && (
        <p className="text-[11px] text-content-faint">{t("dm.noPins")}</p>
      )}
      <ul className="max-h-40 space-y-1 overflow-y-auto">
        {pins.map((pin) => (
          <li key={pin.id}>
            <button
              type="button"
              className="w-full truncate rounded px-2 py-1 text-left text-[12px] text-content-muted hover:bg-bg-hover"
              onClick={() => void jumpToMessage(conversationId, pin.messageId)}
            >
              {pin.preview}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DmFavoritesPanel() {
  const { t } = useTranslation();
  const open = useDmStore((s) => s.favoritesPanelOpen);
  const setOpen = useDmStore((s) => s.setFavoritesPanelOpen);
  const jumpToMessage = useDmStore((s) => s.jumpToMessage);
  const [saved, setSaved] = useState<DmSavedMessageDTO[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    void api
      .listSavedDmMessages()
      .then((res) => setSaved(res.saved))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  return (
    <div className="border-b border-border bg-bg-raised px-3 py-2">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-semibold text-content">{t("dm.favorites")}</p>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          {t("common.close", { defaultValue: "Close" })}
        </Button>
      </div>
      {loading && <Spinner />}
      {!loading && saved.length === 0 && (
        <p className="text-[11px] text-content-faint">{t("dm.noFavorites")}</p>
      )}
      <ul className="max-h-40 space-y-1 overflow-y-auto">
        {saved.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className="w-full truncate rounded px-2 py-1 text-left text-[12px] text-content-muted hover:bg-bg-hover"
              onClick={() => void jumpToMessage(item.conversationId, item.messageId)}
            >
              {item.unavailable ? t("dm.messageUnavailable") : item.preview}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
