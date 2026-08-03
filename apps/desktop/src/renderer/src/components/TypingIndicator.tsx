import { useAuthStore } from "../store/auth.js";
import type { TypingUser } from "../store/chat.js";
import { useChatStore } from "../store/chat.js";

// Stable empty reference so the selector doesn't return a new array each render
// (which would trigger an infinite update loop in Zustand).
const EMPTY_TYPING: TypingUser[] = [];

export function TypingIndicator({ channelId }: { channelId: string }) {
  const typing = useChatStore((s) => s.typingByChannel[channelId] ?? EMPTY_TYPING);
  const currentUserId = useAuthStore((s) => s.user?.id);

  const others = typing.filter((u) => u.userId !== currentUserId);
  if (others.length === 0) return <div className="h-5" />;

  const names = others.map((u) => u.displayName);
  const label =
    names.length === 1
      ? `${names[0]} is typing`
      : names.length === 2
        ? `${names[0]} and ${names[1]} are typing`
        : "Several people are typing";

  return (
    <div className="flex h-5 items-center gap-1 px-4 text-xs text-content-faint">
      <span className="flex gap-0.5">
        <span className="h-1 w-1 animate-bounce rounded-full bg-content-faint [animation-delay:-0.2s]" />
        <span className="h-1 w-1 animate-bounce rounded-full bg-content-faint [animation-delay:-0.1s]" />
        <span className="h-1 w-1 animate-bounce rounded-full bg-content-faint" />
      </span>
      {label}…
    </div>
  );
}
