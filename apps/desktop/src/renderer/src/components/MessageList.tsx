import { useEffect, useLayoutEffect, useRef } from "react";
import type { MessageDTO } from "@orrbit/shared";
import { useChatStore } from "../store/chat.js";
import { useAuthStore } from "../store/auth.js";
import { MessageItem } from "./MessageItem.js";
import { CenteredSpinner, Spinner } from "./ui/Spinner.js";
import { Icon } from "./ui/Icons.js";

const GROUP_GAP_MS = 5 * 60 * 1000;

function shouldShowHeader(current: MessageDTO, previous: MessageDTO | undefined): boolean {
  if (!previous) return true;
  if (previous.author.id !== current.author.id) return true;
  const gap =
    new Date(current.createdAt).getTime() - new Date(previous.createdAt).getTime();
  return gap > GROUP_GAP_MS;
}

export function MessageList({ channelId }: { channelId: string }) {
  const messages = useChatStore((s) => s.messagesByChannel[channelId]);
  const loadingMessages = useChatStore((s) => s.loadingMessages);
  const loadingOlder = useChatStore((s) => s.loadingOlder);
  const hasMore = useChatStore((s) => s.hasMoreByChannel[channelId] ?? false);
  const loadOlder = useChatStore((s) => s.loadOlderMessages);
  const currentUserId = useAuthStore((s) => s.user?.id);

  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastCountRef = useRef(0);

  // Auto-scroll to the bottom when new messages arrive at the end.
  useLayoutEffect(() => {
    const count = messages?.length ?? 0;
    if (count > lastCountRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: "auto" });
    }
    lastCountRef.current = count;
  }, [messages]);

  // Load older messages when scrolled near the top.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      if (el.scrollTop < 60 && hasMore && !loadingOlder) {
        const prevHeight = el.scrollHeight;
        void loadOlder(channelId).then(() => {
          // Preserve scroll position after prepending older messages.
          requestAnimationFrame(() => {
            el.scrollTop = el.scrollHeight - prevHeight;
          });
        });
      }
    };
    el.addEventListener("scroll", onScroll);
    return () => el.removeEventListener("scroll", onScroll);
  }, [channelId, hasMore, loadingOlder, loadOlder]);

  if (loadingMessages && !messages) {
    return <CenteredSpinner label="Loading messages..." />;
  }

  if (messages && messages.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-content-muted">
        <div className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-bg-raised text-content-faint">
          <Icon name="message" size={17} />
        </div>
        <p className="text-sm">This is the beginning of the channel.</p>
        <p className="text-xs text-content-faint">Send the first message below.</p>
      </div>
    );
  }

  return (
    <div ref={scrollRef} className="flex-1 overflow-y-auto py-4">
      {loadingOlder && (
        <div className="flex justify-center py-2">
          <Spinner className="h-4 w-4" />
        </div>
      )}
      {messages?.map((message, idx) => (
        <MessageItem
          key={message.id}
          message={message}
          showHeader={shouldShowHeader(message, messages[idx - 1])}
          isOwn={message.author.id === currentUserId}
        />
      ))}
      <div ref={bottomRef} />
    </div>
  );
}
