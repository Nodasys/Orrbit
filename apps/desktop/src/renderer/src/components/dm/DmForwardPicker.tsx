import { useTranslation } from "react-i18next";
import { dmConversationTitle, useDmStore } from "../../store/dm.js";
import { Button } from "../ui/Button.js";

export function DmForwardPicker() {
  const { t } = useTranslation();
  const forwardMessageIds = useDmStore((s) => s.forwardMessageIds);
  const conversations = useDmStore((s) => s.conversations);
  const closeForward = useDmStore((s) => s.closeForwardPicker);
  const forwardTo = useDmStore((s) => s.forwardSelectedMessages);
  const exitSelection = useDmStore((s) => s.exitSelectionMode);

  if (!forwardMessageIds || forwardMessageIds.length === 0) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/40 p-4">
      <div className="flex max-h-[70vh] w-full max-w-sm flex-col rounded-lg border border-border bg-bg-panel shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-content">{t("dm.forwardTo")}</h2>
          <Button size="sm" variant="ghost" onClick={closeForward}>
            {t("common.close", { defaultValue: "Close" })}
          </Button>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto p-2">
          {conversations.map((conversation) => (
            <li key={conversation.id}>
              <button
                type="button"
                className="w-full rounded-md px-3 py-2 text-left text-sm text-content hover:bg-bg-hover"
                onClick={() => {
                  void forwardTo([conversation.id]).then(() => {
                    exitSelection();
                    closeForward();
                  });
                }}
              >
                {dmConversationTitle(conversation)}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
