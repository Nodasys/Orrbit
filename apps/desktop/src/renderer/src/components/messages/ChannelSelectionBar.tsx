import { useTranslation } from "react-i18next";
import { useChatStore } from "../../store/chat.js";
import { Button } from "../ui/Button.js";

export function ChannelSelectionBar({ channelId }: { channelId: string }) {
  const { t } = useTranslation();
  const selectedIds = useChatStore((s) => s.selectedMessageIds);
  const exitSelection = useChatStore((s) => s.exitSelectionMode);
  const setQuoteTargets = useChatStore((s) => s.setQuoteTargets);
  const openForward = useChatStore((s) => s.openForwardPicker);

  if (selectedIds.length === 0) return null;

  return (
    <div className="flex items-center justify-between gap-2 border-t border-border bg-bg-raised px-3 py-2">
      <p className="text-xs text-content-muted">
        {t("message.selectedCount", { count: selectedIds.length })}
      </p>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setQuoteTargets(channelId, selectedIds);
            exitSelection();
          }}
        >
          {t("message.quote")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => openForward(selectedIds)}>
          {t("message.forward")}
        </Button>
        <Button size="sm" variant="ghost" onClick={exitSelection}>
          {t("common.cancel", { defaultValue: "Cancel" })}
        </Button>
      </div>
    </div>
  );
}
