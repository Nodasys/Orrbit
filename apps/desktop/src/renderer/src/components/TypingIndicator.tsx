import { useTranslation } from "react-i18next";
import { useAuthStore } from "../store/auth.js";
import type { TypingUser } from "../store/chat.js";
import { useChatStore } from "../store/chat.js";

// Stable empty reference so the selector doesn't return a new array each render
// (which would trigger an infinite update loop in Zustand).
const EMPTY_TYPING: TypingUser[] = [];

export function TypingIndicator({ channelId }: { channelId: string }) {
  const { t } = useTranslation();
  const typing = useChatStore((s) => s.typingByChannel[channelId] ?? EMPTY_TYPING);
  const currentUserId = useAuthStore((s) => s.user?.id);

  const names = typing.filter((u) => u.userId !== currentUserId).map((u) => u.displayName);
  // The row keeps its height so the message list does not jump when someone starts typing.
  if (names.length === 0) return <div className="h-6 shrink-0" />;

  const label =
    names.length === 1
      ? t("dm.group.typing.one", { name: names[0] })
      : names.length === 2
        ? t("dm.group.typing.two", { name1: names[0], name2: names[1] })
        : t("composer.severalTyping");

  return (
    <div
      className="flex h-6 shrink-0 animate-fade-in items-center gap-2 px-5 text-xs text-content-muted"
      aria-live="polite"
    >
      <span className="flex items-center gap-[3px] rounded-full bg-bg-raised px-2 py-1.5">
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-content-faint [animation-delay:-0.3s]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-content-faint [animation-delay:-0.15s]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-content-faint" />
      </span>
      <span className="truncate">{label}</span>
    </div>
  );
}
