import type { ChannelDTO } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { useChatStore } from "../store/chat.js";
import { useSettingsStore } from "../store/settings.js";
import { HeaderIconButton, ShowSidebarButton } from "./layout/LayoutPanelControls.js";
import { ConversationSecurityStatus } from "./security/ConversationSecurityStatus.js";
import { ChannelIcon } from "./ui/ChannelIcon.js";

export function ChatHeader({ channel }: { channel: ChannelDTO }) {
  const { t } = useTranslation();
  const setPinnedPanelOpen = useChatStore((s) => s.setPinnedPanelOpen);
  const setFavoritesPanelOpen = useChatStore((s) => s.setFavoritesPanelOpen);
  const showMemberList = useSettingsStore((s) => s.machine?.showMemberList ?? true);
  const updateMachine = useSettingsStore((s) => s.updateMachine);

  return (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border-subtle px-3">
      <ShowSidebarButton />
      <ChannelIcon
        kind={channel.kind}
        type={channel.type}
        size={18}
        className="shrink-0 text-content-faint"
      />
      <h2 className="shrink-0 text-[15px] font-semibold text-content">{channel.name}</h2>
      {channel.type === "private" && (
        <span
          className="shrink-0 rounded bg-bg-hover px-1.5 py-0.5 text-[10px] font-medium text-content-faint"
          title={t("channels.privateHint")}
        >
          {t("channels.privateBadge")}
        </span>
      )}
      {channel.topic ? (
        <>
          <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />
          <p
            className="min-w-0 flex-1 truncate text-[13px] text-content-muted"
            title={channel.topic}
          >
            {channel.topic}
          </p>
        </>
      ) : (
        <div className="flex-1" />
      )}
      <div className="flex shrink-0 items-center gap-0.5">
        <ConversationSecurityStatus mode="SERVER_ENCRYPTED" compact />
        <HeaderIconButton
          icon="pin"
          label={t("message.pins")}
          onClick={() => setPinnedPanelOpen(true)}
        />
        <HeaderIconButton
          icon="star"
          label={t("message.favorites")}
          onClick={() => setFavoritesPanelOpen(true)}
        />
        <HeaderIconButton
          icon="team"
          label={showMemberList ? t("layout.hideMembers") : t("layout.showMembers")}
          pressed={showMemberList}
          onClick={() => void updateMachine({ showMemberList: !showMemberList })}
        />
      </div>
    </div>
  );
}
