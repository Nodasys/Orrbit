import type { MessageDTO } from "@orrbit/shared";
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../lib/cn.js";
import { useAuthStore } from "../store/auth.js";
import { useChatStore } from "../store/chat.js";
import { MessageItem } from "./MessageItem.js";
import { Icon } from "./ui/Icons.js";
import { CenteredSpinner, Spinner } from "./ui/Spinner.js";

const GROUP_GAP_MS = 5 * 60 * 1000;
/** Within this distance of the bottom, new messages keep the list pinned to the latest one. */
const STICK_THRESHOLD_PX = 160;
/** Past this distance, the "jump to latest" button appears. */
const JUMP_THRESHOLD_PX = 480;

function shouldShowHeader(current: MessageDTO, previous: MessageDTO | undefined): boolean {
  if (!previous) return true;
  if (previous.author.id !== current.author.id) return true;
  if (!sameDay(previous.createdAt, current.createdAt)) return true;
  const gap = new Date(current.createdAt).getTime() - new Date(previous.createdAt).getTime();
  return gap > GROUP_GAP_MS;
}

function sameDay(a: string, b: string): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

function DaySeparator({ iso }: { iso: string }) {
  const { t, i18n } = useTranslation();
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const label =
    date.toDateString() === today.toDateString()
      ? t("chat.today")
      : date.toDateString() === yesterday.toDateString()
        ? t("chat.yesterday")
        : date.toLocaleDateString(i18n.language, {
            weekday: "long",
            day: "numeric",
            month: "long",
            ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
          });
  return (
    <div className="my-4 flex items-center gap-3 px-5" role="separator" aria-label={label}>
      <span className="h-px flex-1 bg-border-subtle" />
      <span className="rounded-full border border-border-subtle px-2.5 py-0.5 text-[11px] font-medium capitalize text-content-faint">
        {label}
      </span>
      <span className="h-px flex-1 bg-border-subtle" />
    </div>
  );
}

export function MessageList({ channelId }: { channelId: string }) {
  const { t } = useTranslation();
  const messages = useChatStore((s) => s.messagesByChannel[channelId]);
  const loadingMessages = useChatStore((s) => s.loadingMessages);
  const loadingOlder = useChatStore((s) => s.loadingOlder);
  const hasMore = useChatStore((s) => s.hasMoreByChannel[channelId] ?? false);
  const inHistory = useChatStore((s) => s.historyWindowByChannel[channelId] ?? false);
  const loadOlder = useChatStore((s) => s.loadOlderMessages);
  const jumpToLatest = useChatStore((s) => s.jumpToLatest);
  const currentUserId = useAuthStore((s) => s.user?.id);

  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastIdRef = useRef<string | undefined>(undefined);
  const channelRef = useRef<string | null>(null);
  const nearBottomRef = useRef(true);
  const [farFromBottom, setFarFromBottom] = useState(false);
  const [unseen, setUnseen] = useState(0);

  // Follow the conversation only when the reader is already at the bottom (or just sent a
  // message); reading history is never interrupted, the new arrivals are counted instead.
  useLayoutEffect(() => {
    const last = messages?.at(-1);
    const switched = channelRef.current !== channelId;
    channelRef.current = channelId;
    if (switched || lastIdRef.current === undefined) {
      lastIdRef.current = last?.id;
      nearBottomRef.current = true;
      setUnseen(0);
      bottomRef.current?.scrollIntoView({ behavior: "auto" });
      return;
    }
    if (!last || last.id === lastIdRef.current) return;
    lastIdRef.current = last.id;
    // A jump replaced the list with a page of history: the jump scrolls to its own target.
    if (inHistory) return;
    if (nearBottomRef.current || last.author.id === currentUserId) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    } else {
      setUnseen((count) => count + 1);
    }
  }, [messages, channelId, currentUserId, inHistory]);

  // Bound through React so it exists as soon as the list renders, even after a spinner.
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottomRef.current = distance < STICK_THRESHOLD_PX;
    setFarFromBottom(distance > JUMP_THRESHOLD_PX);
    if (nearBottomRef.current) setUnseen(0);
    if (el.scrollTop < 60 && hasMore && !loadingOlder) {
      const prevHeight = el.scrollHeight;
      void loadOlder(channelId).then(() => {
        requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight - prevHeight;
        });
      });
    }
  };

  const goToLatest = async () => {
    setUnseen(0);
    await jumpToLatest(channelId);
    requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }));
  };

  if (loadingMessages && !messages) {
    return <CenteredSpinner label={t("chat.loadingMessages")} />;
  }

  if (messages && messages.length === 0) {
    return (
      <div className="flex h-full flex-1 flex-col items-center justify-center gap-2 text-center text-content-muted">
        <div className="mb-1 flex h-12 w-12 animate-pop-in items-center justify-center rounded-2xl bg-brand/10 text-brand">
          <Icon name="message" size={22} />
        </div>
        <p className="text-sm font-medium text-content">{t("chat.channelStart")}</p>
        <p className="text-xs text-content-faint">{t("chat.channelStartHint")}</p>
      </div>
    );
  }

  const showJump = farFromBottom || inHistory || unseen > 0;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        onScroll={onScroll}
        data-dense-list
        className="min-h-0 flex-1 overflow-y-auto px-1 py-5"
      >
        {loadingOlder && (
          <div className="flex justify-center py-2">
            <Spinner className="h-4 w-4" />
          </div>
        )}
        {messages?.map((message, idx) => {
          const previous = messages[idx - 1];
          const groupStart = shouldShowHeader(message, previous);
          const newDay = !previous || !sameDay(previous.createdAt, message.createdAt);
          return (
            <Fragment key={message.id}>
              {newDay && <DaySeparator iso={message.createdAt} />}
              <MessageItem
                message={message}
                showHeader={groupStart}
                isOwn={message.author.id === currentUserId}
                groupStart={groupStart && !newDay}
              />
            </Fragment>
          );
        })}
        <div ref={bottomRef} />
      </div>
      <button
        type="button"
        onClick={() => void goToLatest()}
        aria-hidden={!showJump}
        tabIndex={showJump ? 0 : -1}
        className={cn(
          "absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-border bg-bg-panel/95 px-3.5 py-1.5 text-[12.5px] font-medium shadow-theme backdrop-blur",
          "transition-[opacity,transform,background-color] duration-200 ease-out hover:bg-bg-hover",
          showJump ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-2 opacity-0",
          unseen > 0 ? "text-brand" : "text-content",
        )}
      >
        <Icon name="arrowUp" size={14} className="rotate-180" />
        {unseen > 0 ? t("chat.newMessages", { count: unseen }) : t("chat.jumpToLatest")}
      </button>
    </div>
  );
}
