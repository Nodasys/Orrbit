import { useMemo } from "react";
import { useChatStore } from "../store/chat.js";
import { ChatHeader } from "./ChatHeader.js";
import { MessageList } from "./MessageList.js";
import { MessageComposer } from "./MessageComposer.js";
import { TypingIndicator } from "./TypingIndicator.js";
import { Icon } from "./ui/Icons.js";

export function ChatArea() {
  const channels = useChatStore((s) => s.channels);
  const activeChannelId = useChatStore((s) => s.activeChannelId);

  const channel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) ?? null,
    [channels, activeChannelId],
  );

  if (!channel) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 bg-bg-panel text-content-muted">
        <div className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-bg-raised text-brand">
          <Icon name="hash" size={18} />
        </div>
        <p className="text-sm">Select a channel to start collaborating.</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg-panel">
      <ChatHeader channel={channel} />
      <MessageList channelId={channel.id} />
      <TypingIndicator channelId={channel.id} />
      <div className="shrink-0">
        <MessageComposer channelId={channel.id} channelName={channel.name} />
      </div>
    </div>
  );
}
