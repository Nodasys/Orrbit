import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  type AnchoredPopoverPosition,
  computeAnchoredPosition,
} from "../../lib/anchored-popover.js";
import { cn } from "../../lib/cn.js";
import {
  getCachedRecentEmojis,
  loadRecentEmojis,
  rememberEmojiUsage,
  subscribeRecentEmojis,
} from "../../lib/recent-emojis.js";
import { useChatStore } from "../../store/chat.js";
import { useDmStore } from "../../store/dm.js";
import { useReactionPickerStore } from "../../store/reactionPicker.js";
import { EmojiPicker } from "./EmojiPicker.js";

/**
 * Single hosted reaction / emoji picker for the whole app.
 * Messages open it via `useReactionPickerStore` instead of mounting their own.
 */
export function ReactionPickerHost() {
  const { t } = useTranslation();
  const target = useReactionPickerStore((s) => s.target);
  const openFull = useReactionPickerStore((s) => s.openFull);
  const close = useReactionPickerStore((s) => s.close);
  const toggleChannel = useChatStore((s) => s.toggleReaction);
  const toggleDm = useDmStore((s) => s.toggleReaction);
  const panelRef = useRef<HTMLDivElement>(null);
  const [recent, setRecent] = useState(getCachedRecentEmojis);
  const [position, setPosition] = useState<AnchoredPopoverPosition>({
    left: 0,
    top: 0,
    side: "top",
  });
  const submitting = useRef(false);

  const activeChannelId = useChatStore((s) => s.activeChannelId);
  const activeConversationId = useDmStore((s) => s.activeConversationId);

  useEffect(() => {
    close();
  }, [activeChannelId, activeConversationId, close]);

  useEffect(() => subscribeRecentEmojis(setRecent), []);
  useEffect(() => {
    if (target) void loadRecentEmojis();
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const reposition = () => {
      const panel = panelRef.current;
      if (!panel) return;
      setPosition(
        computeAnchoredPosition({
          anchor: target.anchor,
          popoverWidth: panel.offsetWidth,
          popoverHeight: panel.offsetHeight,
          preferredSide: "top",
          align: "end",
          offset: 6,
        }),
      );
    };
    reposition();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const onPointer = (event: MouseEvent) => {
      if (panelRef.current?.contains(event.target as Node)) return;
      close();
    };
    const timer = window.setTimeout(() => window.addEventListener("mousedown", onPointer), 0);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [target, close]);

  const quickEmojis = useMemo(() => {
    const merged = [...recent];
    for (const emoji of getCachedRecentEmojis()) {
      if (!merged.includes(emoji)) merged.push(emoji);
    }
    return merged.slice(0, 6);
  }, [recent]);

  if (!target || typeof document === "undefined") return null;

  const select = async (emoji: string) => {
    if (submitting.current) return;
    submitting.current = true;
    rememberEmojiUsage(emoji);
    try {
      if (target.kind === "dm") {
        await toggleDm(target.conversationId, target.messageId, emoji);
      } else {
        await toggleChannel(target.conversationId, target.messageId, emoji);
      }
      close();
    } finally {
      submitting.current = false;
    }
  };

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={t("message.addReaction")}
      style={{ left: position.left, top: position.top }}
      className={cn(
        "fixed z-[115] overflow-hidden rounded-xl border border-border bg-bg-panel shadow-2xl",
        target.mode === "quick" ? "p-1.5" : "",
      )}
      data-reaction-picker=""
    >
      {target.mode === "quick" ? (
        <div className="flex items-center gap-0.5">
          {quickEmojis.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="rounded-lg px-2 py-1.5 text-xl leading-none transition-colors hover:bg-bg-hover focus-visible:bg-bg-hover focus-visible:outline-none"
              aria-label={t("message.reactWith", {
                emoji,
                defaultValue: "React with {{emoji}}",
              })}
              onClick={() => void select(emoji)}
            >
              {emoji}
            </button>
          ))}
          <button
            type="button"
            className="ml-0.5 rounded-lg border border-border px-2 py-1.5 text-[11px] font-medium text-content-muted hover:bg-bg-hover hover:text-content"
            onClick={() => openFull()}
            aria-label={t("emoji.more", { defaultValue: "More emojis" })}
          >
            {t("emoji.more", { defaultValue: "More" })}
          </button>
        </div>
      ) : (
        <EmojiPicker
          mode="react"
          recentEmojis={recent}
          onSelect={(emoji) => void select(emoji)}
          onClose={close}
        />
      )}
    </div>,
    document.body,
  );
}
