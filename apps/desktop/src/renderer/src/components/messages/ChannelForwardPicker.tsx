import { useTranslation } from "react-i18next";
import { useChatStore } from "../../store/chat.js";
import { ChannelIcon } from "../ui/ChannelIcon.js";
import { Button } from "../ui/Button.js";

export function ChannelForwardPicker() {
  const { t } = useTranslation();
  const forwardMessageIds = useChatStore((s) => s.forwardMessageIds);
  const channels = useChatStore((s) => s.channels);
  const activeChannelId = useChatStore((s) => s.activeChannelId);
  const closeForward = useChatStore((s) => s.closeForwardPicker);
  const forwardTo = useChatStore((s) => s.forwardSelectedMessages);
  const exitSelection = useChatStore((s) => s.exitSelectionMode);

  if (!forwardMessageIds || forwardMessageIds.length === 0) return null;

  const destinations = channels.filter((channel) => channel.id !== activeChannelId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/40 p-4">
      <div className="flex max-h-[70vh] w-full max-w-sm flex-col rounded-lg border border-border bg-bg-panel shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-content">{t("message.forwardTo")}</h2>
          <Button size="sm" variant="ghost" onClick={closeForward}>
            {t("common.close", { defaultValue: "Close" })}
          </Button>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto p-2">
          {destinations.length === 0 && (
            <li className="px-3 py-2 text-sm text-content-muted">
              {t("message.noForwardDestinations")}
            </li>
          )}
          {destinations.map((channel) => (
            <li key={channel.id}>
              <button
                type="button"
                className="w-full rounded-md px-3 py-2 text-left text-sm text-content hover:bg-bg-hover"
                onClick={() => {
                  void forwardTo([channel.id]).then(() => {
                    exitSelection();
                    closeForward();
                  });
                }}
              >
                <div className="flex items-center gap-2">
                  <ChannelIcon kind={channel.kind} type={channel.type} size={14} />
                  <span>{channel.name}</span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
