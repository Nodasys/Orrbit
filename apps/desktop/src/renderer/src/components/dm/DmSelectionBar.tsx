import { useTranslation } from "react-i18next";
import { useDmStore } from "../../store/dm.js";
import { Button } from "../ui/Button.js";

export function DmSelectionBar({ conversationId }: { conversationId: string }) {
  const { t } = useTranslation();
  const selectedIds = useDmStore((s) => s.selectedMessageIds);
  const exitSelection = useDmStore((s) => s.exitSelectionMode);
  const setQuoteTargets = useDmStore((s) => s.setQuoteTargets);
  const openForward = useDmStore((s) => s.openForwardPicker);

  if (selectedIds.length === 0) return null;

  return (
    <div className="flex items-center justify-between gap-2 border-t border-border bg-bg-raised px-3 py-2">
      <p className="text-xs text-content-muted">
        {t("dm.selectedCount", { count: selectedIds.length })}
      </p>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setQuoteTargets(conversationId, selectedIds);
            exitSelection();
          }}
        >
          {t("dm.quote")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => openForward(selectedIds)}>
          {t("dm.forward")}
        </Button>
        <Button size="sm" variant="ghost" onClick={exitSelection}>
          {t("common.cancel", { defaultValue: "Cancel" })}
        </Button>
      </div>
    </div>
  );
}
