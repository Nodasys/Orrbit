import type { ChannelDTO } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { useChatStore } from "../store/chat.js";
import { useSettingsStore } from "../store/settings.js";
import { useUiStore } from "../store/ui.js";
import { CollapsiblePanelToggle } from "./layout/CollapsiblePanelToggle.js";
import { LayoutPanelControls } from "./layout/LayoutPanelControls.js";
import { ConversationSecurityStatus } from "./security/ConversationSecurityStatus.js";
import { Icon } from "./ui/Icons.js";

export function ChatHeader({ channel }: { channel: ChannelDTO }) {
  const { t } = useTranslation();
  const collapsed = useUiStore((state) => state.conversationsPanelCollapsed);
  const toggleConversationsPanel = useUiStore((state) => state.toggleConversationsPanel);
  const setPinnedPanelOpen = useChatStore((s) => s.setPinnedPanelOpen);
  const setFavoritesPanelOpen = useChatStore((s) => s.setFavoritesPanelOpen);
  const showMemberList = useSettingsStore((s) => s.machine?.showMemberList ?? true);
  const updateMachine = useSettingsStore((s) => s.updateMachine);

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
        name="hash"
        size={14}
        className="shrink-0 text-brand"
        aria-label={
          channel.type === "private"
            ? "Private channel: membership restricted, server-readable"
            : undefined
        }
      />
      <h2 className="shrink-0 text-xs font-semibold text-content">{channel.name}</h2>
      {channel.type === "private" && (
        <span
          className="text-[10px] text-content-faint"
          title="Membership is restricted. This does not mean end-to-end encryption."
        >
          Private channel
        </span>
      )}
      {channel.topic && (
        <>
          <span className="shrink-0 text-content-faint">·</span>
          <p className="min-w-0 flex-1 truncate text-[11px] text-content-muted">{channel.topic}</p>
        </>
      )}
      <div className="app-no-drag ml-auto flex shrink-0 items-center gap-1">
        <ConversationSecurityStatus mode="SERVER_ENCRYPTED" compact />
        <LayoutPanelControls showMembersToggle />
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
          type="button"
          title={showMemberList ? t("layout.hideMembers") : t("layout.showMembers")}
          aria-label={showMemberList ? t("layout.hideMembers") : t("layout.showMembers")}
          onClick={() => void updateMachine({ showMemberList: !showMemberList })}
          className="rounded-md border border-border p-1.5 text-content-faint hover:bg-bg-hover hover:text-content xl:hidden"
        >
          <Icon name="menu" size={14} />
        </button>
      </div>
    </div>
  );
}
