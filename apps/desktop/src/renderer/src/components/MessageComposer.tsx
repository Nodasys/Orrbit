import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LIMITS } from "@orrbit/shared";
import { useChatStore } from "../store/chat.js";
import { socketManager } from "../lib/socket.js";
import { composerShellClass, composerSendButtonClass } from "../lib/fieldStyles.js";
import { MentionComposer, type MentionComposerHandle } from "./messages/MentionComposer.js";

export function MessageComposer({
  channelId,
  channelName,
}: {
  channelId: string;
  channelName: string;
}) {
  const { t } = useTranslation();
  const sendMessage = useChatStore((s) => s.sendMessage);
  const members = useChatStore((s) => s.workspaceMembers);
  const channels = useChatStore((s) => s.channels);
  const [value, setValue] = useState("");
  const typingRef = useRef(false);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composerRef = useRef<MentionComposerHandle>(null);

  useEffect(() => {
    setValue("");
    stopTyping();
  }, [channelId]);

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
    if (!trimmed) return;
    sendMessage(channelId, {
      content: trimmed.slice(0, LIMITS.MESSAGE_MAX_LENGTH),
      mentionedUserIds: payload.mentionedUserIds,
      mentionedChannelIds: payload.mentionedChannelIds,
    });
    setValue("");
    stopTyping();
  };

  return (
    <div className="px-4 pb-4 pt-2">
      <div className={composerShellClass}>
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
          disabled={!value.trim()}
          className={composerSendButtonClass}
        >
          {t("composer.send")}
        </button>
      </div>
    </div>
  );
}
