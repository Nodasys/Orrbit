import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { GifItemDTO, WorkspaceGifSettingsDTO } from "@orrbit/shared";
import { LIMITS } from "@orrbit/shared";
import { api } from "../lib/api.js";
import { useChatStore } from "../store/chat.js";
import { canSendMessages } from "../lib/connection-send-policy.js";
import { useConnectionStore } from "../store/connection.js";
import { useMessageUiStore } from "../store/messageUi.js";
import { useThreadStore } from "../store/thread.js";
import { socketManager } from "../lib/socket.js";
import { composerShellClass, composerSendButtonClass } from "../lib/fieldStyles.js";
import { MentionComposer, type MentionComposerHandle } from "./messages/MentionComposer.js";
import { GifPicker } from "./messages/GifMessage.js";
import { EmojiPickerPopover } from "./messages/EmojiPicker.js";
import { cn } from "../lib/cn.js";
import { Icon } from "./ui/Icons.js";

export function MessageComposer({
  channelId,
  channelName,
  threadRootMessageId,
  disabled = false,
  compact = false,
}: {
  channelId: string;
  channelName: string;
  threadRootMessageId?: string;
  disabled?: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const sendMessage = useChatStore((s) => s.sendMessage);
  const sendGifMessage = useChatStore((s) => s.sendGifMessage);
  const sendThreadReply = useThreadStore((s) => s.sendThreadReply);
  const replyTarget = useMessageUiStore((s) => s.replyTarget);
  const setReplyTarget = useMessageUiStore((s) => s.setReplyTarget);
  const activeWorkspaceId = useChatStore((s) => s.activeWorkspaceId);
  const members = useChatStore((s) => s.workspaceMembers);
  const channels = useChatStore((s) => s.channels);
  const connectionPhase = useConnectionStore((s) => s.phase);
  const apiReachable = useConnectionStore((s) => s.apiReachable);
  const canSend = canSendMessages(connectionPhase, apiReachable);
  const composerBlocked = !canSend || disabled;
  const showWaitingHint = !canSend && connectionPhase !== "initializing";
  const [value, setValue] = useState("");
  const [gifOpen, setGifOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [recentEmojis, setRecentEmojis] = useState<string[]>([]);
  const [gifSettings, setGifSettings] = useState<WorkspaceGifSettingsDTO | null>(null);
  const typingRef = useRef(false);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composerRef = useRef<MentionComposerHandle>(null);
  const gifsEnabled = gifSettings?.gifsEnabled !== false && gifSettings?.provider !== "disabled";
  const activeReply = !threadRootMessageId && replyTarget?.channelId === channelId ? replyTarget : null;

  useEffect(() => {
    setValue("");
    stopTyping();
  }, [channelId, threadRootMessageId]);

  useEffect(() => {
    if (!activeWorkspaceId) {
      setGifSettings(null);
      return;
    }
    void api.getWorkspaceGifSettings(activeWorkspaceId).then((result) => setGifSettings(result.settings));
    void api.getUserEmojiUsage().then((result) => setRecentEmojis(result.usage.map((item) => item.emoji)));
  }, [activeWorkspaceId]);

  const startTyping = () => {
    if (!typingRef.current) {
      typingRef.current = true;
      if (threadRootMessageId) {
        socketManager.threadTypingStart(channelId, threadRootMessageId);
      } else {
        socketManager.typingStart(channelId);
      }
    }
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = setTimeout(stopTyping, 2500);
  };

  const stopTyping = () => {
    if (typingRef.current) {
      typingRef.current = false;
      if (threadRootMessageId) {
        socketManager.threadTypingStop(channelId, threadRootMessageId);
      } else {
        socketManager.typingStop(channelId);
      }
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
    if (!trimmed || composerBlocked) return;
    if (threadRootMessageId) {
      sendThreadReply(channelId, threadRootMessageId, {
        content: trimmed.slice(0, LIMITS.MESSAGE_MAX_LENGTH),
        mentionedUserIds: payload.mentionedUserIds,
        mentionedChannelIds: payload.mentionedChannelIds,
      });
    } else {
      sendMessage(channelId, {
        content: trimmed.slice(0, LIMITS.MESSAGE_MAX_LENGTH),
        mentionedUserIds: payload.mentionedUserIds,
        mentionedChannelIds: payload.mentionedChannelIds,
        replyToMessageId: activeReply?.messageId ?? null,
      });
      if (activeReply) setReplyTarget(null);
    }
    setValue("");
    stopTyping();
  };

  const onGifSelect = (gif: GifItemDTO) => {
    if (composerBlocked) return;
    void sendGifMessage(channelId, gif, threadRootMessageId ?? null);
  };

  return (
    <div className={compact ? "" : "px-4 pb-4 pt-2"}>
      {activeReply && (
        <div className="mb-2 flex items-start justify-between gap-2 rounded-md border border-border bg-bg-panel px-3 py-2">
          <div className="min-w-0">
            <p className="text-[11px] text-content-faint">
              {t("message.replyingTo", { author: activeReply.authorName })}
            </p>
            <p className="truncate text-sm text-content-muted">
              {activeReply.deleted ? t("message.originalUnavailable") : activeReply.excerpt}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReplyTarget(null)}
            className="shrink-0 rounded-md p-1 text-content-faint hover:bg-bg-hover hover:text-content"
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
      {showWaitingHint && (
        <p className="mb-2 text-xs text-content-faint">
          {connectionPhase === "offline"
            ? t("connection.offlineComposer")
            : t("connection.waitingComposer")}
        </p>
      )}
      <div className={composerShellClass}>
        <div className="relative shrink-0">
          <button
            type="button"
            disabled={composerBlocked}
            onClick={() => setEmojiOpen((open) => !open)}
            className="app-no-drag rounded-md px-2 py-1 text-xs text-content-muted hover:bg-bg-hover hover:text-content disabled:opacity-40"
          >
            🙂
          </button>
          <EmojiPickerPopover
            open={emojiOpen}
            mode="insert"
            recentEmojis={recentEmojis}
            onSelect={(emoji) => {
              composerRef.current?.insertAtCaret(emoji);
              setEmojiOpen(false);
            }}
            onClose={() => setEmojiOpen(false)}
          />
        </div>
        <button
          type="button"
          disabled={composerBlocked || !gifsEnabled}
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
          placeholder={
            threadRootMessageId
              ? t("message.threadReplyPlaceholder")
              : t("composer.messagePlaceholder", { channel: channelName })
          }
          members={members}
          channels={channels}
          disabled={composerBlocked}
        />
        <button
          type="button"
          onClick={() => composerRef.current?.submit()}
          disabled={!value.trim() || composerBlocked}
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
