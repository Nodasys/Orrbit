import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { GifItemDTO, WorkspaceGifSettingsDTO } from "@orrbit/shared";
import { LIMITS } from "@orrbit/shared";
import { api } from "../lib/api.js";
import { useChatStore } from "../store/chat.js";
import { useConnectionStore } from "../store/connection.js";
import { socketManager } from "../lib/socket.js";
import { composerShellClass, composerSendButtonClass } from "../lib/fieldStyles.js";
import { MentionComposer, type MentionComposerHandle } from "./messages/MentionComposer.js";
import { GifPicker } from "./messages/GifMessage.js";
import { cn } from "../lib/cn.js";
import { useRef } from "react";

export function MessageComposer({
  channelId,
  channelName,
}: {
  channelId: string;
  channelName: string;
}) {
  const { t } = useTranslation();
  const sendMessage = useChatStore((s) => s.sendMessage);
  const sendGifMessage = useChatStore((s) => s.sendGifMessage);
  const activeWorkspaceId = useChatStore((s) => s.activeWorkspaceId);
  const members = useChatStore((s) => s.workspaceMembers);
  const channels = useChatStore((s) => s.channels);
  const connectionStatus = useConnectionStore((s) => s.status);
  const [value, setValue] = useState("");
  const [gifOpen, setGifOpen] = useState(false);
  const [gifSettings, setGifSettings] = useState<WorkspaceGifSettingsDTO | null>(null);
  const typingRef = useRef(false);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composerRef = useRef<MentionComposerHandle>(null);
  const offline = connectionStatus === "offline" || socketManager.connectionState !== "connected";
  const gifsEnabled = gifSettings?.gifsEnabled !== false && gifSettings?.provider !== "disabled";

  useEffect(() => {
    setValue("");
    stopTyping();
  }, [channelId]);

  useEffect(() => {
    if (!activeWorkspaceId) {
      setGifSettings(null);
      return;
    }
    void api.getWorkspaceGifSettings(activeWorkspaceId).then((result) => setGifSettings(result.settings));
  }, [activeWorkspaceId]);

  const startTyping = () => {
    if (!typingRef.current) {
      typingRef.current = true;
      socketManager.typingStart(channelId);
    }
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = setTimeout(stopTyping, 2500);
  };

  const stopTyping = () => {
    if (typingRef.current) {
      typingRef.current = false;
      socketManager.typingStop(channelId);
    }
    if (stopTimer.current) {
      clearTimeout(stopTimer.current);
      stopTimer.current = null;
    }
  };

  const submit = (payload: {
    content: string;
    mentionedUserIds: string[];
    mentionedChannelIds: string[];
  }) => {
    const trimmed = payload.content.trim();
    if (!trimmed || offline) return;
    sendMessage(channelId, {
      content: trimmed.slice(0, LIMITS.MESSAGE_MAX_LENGTH),
      mentionedUserIds: payload.mentionedUserIds,
      mentionedChannelIds: payload.mentionedChannelIds,
    });
    setValue("");
    stopTyping();
  };

  const onGifSelect = (gif: GifItemDTO) => {
    if (offline) return;
    void sendGifMessage(channelId, gif);
  };

  return (
    <div className="px-4 pb-4 pt-2">
      {offline && (
        <p className="mb-2 text-xs text-content-faint">{t("connection.offlineComposer")}</p>
      )}
      <div className={composerShellClass}>
        <button
          type="button"
          disabled={offline || !gifsEnabled}
          onClick={() => setGifOpen(true)}
          className={cn(
            "app-no-drag shrink-0 rounded-md px-2 py-1 text-xs text-content-muted hover:bg-bg-hover hover:text-content disabled:opacity-40",
          )}
          title={gifsEnabled ? t("gif.search") : t("gif.unavailable")}
        >
          GIF
        </button>
        <MentionComposer
          ref={composerRef}
          value={value}
          onChange={(next) => {
            setValue(next);
            if (next) startTyping();
            else stopTyping();
          }}
          onSubmit={submit}
          placeholder={t("composer.messagePlaceholder", { channel: channelName })}
          members={members}
          channels={channels}
        />
        <button
          type="button"
          onClick={() => composerRef.current?.submit()}
          disabled={!value.trim() || offline}
          className={composerSendButtonClass}
        >
          {t("composer.send")}
        </button>
      </div>
      {activeWorkspaceId && (
        <GifPicker
          open={gifOpen}
          workspaceId={activeWorkspaceId}
          settings={gifSettings}
          onClose={() => setGifOpen(false)}
          onSelect={onGifSelect}
        />
      )}
    </div>
  );
}
