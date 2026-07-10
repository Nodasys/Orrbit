import { create } from "zustand";
import type { MessageDTO } from "@orrbit/shared";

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
  setReplyTarget: (target: ReplyTarget | null) => void;
  setHighlightMessageId: (messageId: string | null) => void;
}

export const useMessageUiStore = create<MessageUiState>((set) => ({
  replyTarget: null,
  highlightMessageId: null,
  setReplyTarget: (replyTarget) => set({ replyTarget }),
  setHighlightMessageId: (highlightMessageId) => set({ highlightMessageId }),
}));

export function buildReplyTarget(message: MessageDTO, authorName: string): ReplyTarget {
  const excerpt =
    message.type === "gif"
      ? message.gifEmbed?.title ?? "GIF"
      : message.content.replace(/\s+/g, " ").trim().slice(0, 120);
  return {
    messageId: message.id,
    channelId: message.channelId,
    authorName,
    excerpt,
    type: message.type,
    deleted: false,
  };
}
