import type { ChannelDTO } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { useUiStore } from "../store/ui.js";
import { useChatStore } from "../store/chat.js";
import { Icon } from "./ui/Icons.js";
import { CollapsiblePanelToggle } from "./layout/CollapsiblePanelToggle.js";

export function ChatHeader({ channel }: { channel: ChannelDTO }) {
  const { t } = useTranslation();
  const rightPanelOpen = useUiStore((state) => state.isRightPanelOpen);
  const setRightPanelOpen = useUiStore((state) => state.setRightPanelOpen);
  const collapsed = useUiStore((state) => state.conversationsPanelCollapsed);
  const toggleConversationsPanel = useUiStore((state) => state.toggleConversationsPanel);
  const setPinnedPanelOpen = useChatStore((s) => s.setPinnedPanelOpen);
  const setFavoritesPanelOpen = useChatStore((s) => s.setFavoritesPanelOpen);

  return (
    <div className="app-drag flex h-11 shrink-0 items-center gap-3 border-b border-border px-3">
      {collapsed && (
        <CollapsiblePanelToggle
          collapsed={collapsed}
          onToggle={() => void toggleConversationsPanel()}
          className="app-no-drag shrink-0"
        />
      )}
      <Icon
        name={channel.type === "private" ? "lock" : "hash"}
        size={14}
        className="shrink-0 text-brand"
      />
      <h2 className="shrink-0 text-xs font-semibold text-content">{channel.name}</h2>
      {channel.topic && (
        <>
          <span className="shrink-0 text-content-faint">·</span>
          <p className="min-w-0 flex-1 truncate text-[11px] text-content-muted">{channel.topic}</p>
        </>
      )}
      <div className="app-no-drag ml-auto flex shrink-0 items-center gap-1">
        <button
          type="button"
          title={t("message.pins")}
          onClick={() => setPinnedPanelOpen(true)}
          className="rounded-md border border-border px-2 py-1 text-[11px] text-content-muted hover:bg-bg-hover hover:text-content"
        >
          {t("message.pins")}
        </button>
        <button
          type="button"
          title={t("message.favorites")}
          onClick={() => setFavoritesPanelOpen(true)}
          className="rounded-md border border-border px-2 py-1 text-[11px] text-content-muted hover:bg-bg-hover hover:text-content"
        >
          {t("message.favorites")}
        </button>
        <button
          title={rightPanelOpen ? "Hide details" : "Show details"}
          onClick={() => setRightPanelOpen(!rightPanelOpen)}
          className="rounded-md border border-border p-1.5 text-content-faint hover:bg-bg-hover hover:text-content xl:hidden"
        >
          <Icon name="menu" size={14} />
        </button>
      </div>
    </div>
  );
}
