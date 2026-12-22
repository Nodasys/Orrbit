import { type MessageDTO, previewText } from "@orrbit/shared";
import { create } from "zustand";

interface ReplyTarget {
  messageId: string;
  channelId: string;
  authorName: string;
  excerpt: string;
  type: MessageDTO["type"];
  deleted: boolean;
}

interface MessageUiState {
  replyTarget: ReplyTarget | null;
  highlightMessageId: string | null;
  /** Keyboard-selected message in the active list (not edit focus). */
  selectedMessageId: string | null;
  selectedMessageChannelId: string | null;
  setReplyTarget: (target: ReplyTarget | null) => void;
  setHighlightMessageId: (messageId: string | null) => void;
  setSelectedMessage: (messageId: string | null, channelId?: string | null) => void;
}

export const useMessageUiStore = create<MessageUiState>((set) => ({
  replyTarget: null,
  highlightMessageId: null,
  selectedMessageId: null,
  selectedMessageChannelId: null,
  setReplyTarget: (replyTarget) => set({ replyTarget }),
  setHighlightMessageId: (highlightMessageId) => set({ highlightMessageId }),
  setSelectedMessage: (selectedMessageId, channelId = null) =>
    set({
      selectedMessageId,
      selectedMessageChannelId: selectedMessageId ? channelId : null,
    }),
}));

export function buildReplyTarget(message: MessageDTO, authorName: string): ReplyTarget {
  const excerpt =
    message.type === "gif"
      ? (message.gifEmbed?.title ?? "GIF")
      : previewText(message.content).replace(/\s+/g, " ").trim().slice(0, 120);
  return {
    messageId: message.id,
    channelId: message.channelId,
    authorName,
    excerpt,
    type: message.type,
    deleted: false,
  };
}
