import { useMemo } from "react";
import { parseSpoilerSegments, wrapAsSpoiler, type MessageChannelReferenceDTO, type MessageMentionDTO } from "@orrbit/shared";
import { LinkifiedText } from "./LinkifiedText.js";
import { SpoilerText } from "../media/SpoilerText.js";
import { cn } from "../../lib/cn.js";
import { useChatStore } from "../../store/chat.js";
import { useUiStore } from "../../store/ui.js";
import { useUserProfileStore, profileAnchorFromEvent } from "../../store/userProfile.js";

interface MessageContentProps {
  content: string;
  mentions?: MessageMentionDTO[];
  channelReferences?: MessageChannelReferenceDTO[];
  currentUserId?: string | null;
  className?: string;
}

interface ContentSegment {
  type: "text" | "mention" | "channel";
  value: string;
  userId?: string;
  channelId?: string;
  accessible?: boolean;
}

function buildSegments(
  content: string,
  mentions: MessageMentionDTO[],
  channelReferences: MessageChannelReferenceDTO[],
): ContentSegment[] {
  const patterns: Array<{
    index: number;
    length: number;
    segment: ContentSegment;
  }> = [];

  for (const mention of mentions) {
    const needle = `@${mention.displayName}`;
    let from = 0;
    while (from < content.length) {
      const index = content.indexOf(needle, from);
      if (index === -1) break;
      patterns.push({
        index,
        length: needle.length,
        segment: {
          type: "mention",
          value: needle,
          userId: mention.userId,
        },
      });
      from = index + needle.length;
    }
  }

  for (const reference of channelReferences) {
    const needle = `#${reference.name}`;
    let from = 0;
    while (from < content.length) {
      const index = content.indexOf(needle, from);
      if (index === -1) break;
      patterns.push({
        index,
        length: needle.length,
        segment: {
          type: "channel",
          value: needle,
          channelId: reference.channelId,
          accessible: reference.accessible,
        },
      });
      from = index + needle.length;
    }
  }

  patterns.sort((a, b) => a.index - b.index || b.length - a.length);

  const segments: ContentSegment[] = [];
  let cursor = 0;
  for (const match of patterns) {
    if (match.index < cursor) continue;
    if (match.index > cursor) {
      segments.push({ type: "text", value: content.slice(cursor, match.index) });
    }
    segments.push(match.segment);
    cursor = match.index + match.length;
  }
  if (cursor < content.length) {
    segments.push({ type: "text", value: content.slice(cursor) });
  }
  return segments.length > 0 ? segments : [{ type: "text", value: content }];
}

function renderTextWithLinks(text: string, keyPrefix: string) {
  return <LinkifiedText text={text} keyPrefix={keyPrefix} />;
}

function renderTextWithSpoilersAndLinks(text: string, keyPrefix: string) {
  const segments = parseSpoilerSegments(text);
  if (!segments.some((segment) => segment.type === "spoiler")) {
    return renderTextWithLinks(text, keyPrefix);
  }
  return (
    <>
      {segments.map((segment, index) =>
        segment.type === "text" ? (
          <span key={`${keyPrefix}-t-${index}`}>
            {renderTextWithLinks(segment.value, `${keyPrefix}-${index}`)}
          </span>
        ) : (
          <SpoilerText
            key={`${keyPrefix}-s-${index}`}
            content={wrapAsSpoiler(segment.value)}
          />
        ),
      )}
    </>
  );
}

export function MessageContent({
  content,
  mentions = [],
  channelReferences = [],
  currentUserId,
  className,
}: MessageContentProps) {
  const selectChannel = useChatStore((state) => state.selectChannel);
  const selectUiChannel = useUiStore((state) => state.selectChannel);
  const openProfile = useUserProfileStore((state) => state.openProfile);

  const segments = useMemo(
    () => buildSegments(content, mentions, channelReferences),
    [content, mentions, channelReferences],
  );

  return (
    <span className={className}>
      {segments.map((segment, index) => {
        if (segment.type === "text") {
          return (
            <span key={`text-${index}`}>
              {renderTextWithSpoilersAndLinks(segment.value, `text-${index}`)}
            </span>
          );
        }
        if (segment.type === "mention") {
          const isSelf = segment.userId === currentUserId;
          return (
            <button
              key={`mention-${index}`}
              type="button"
              onClick={(event) => {
                if (segment.userId) {
                  openProfile(segment.userId, profileAnchorFromEvent(event));
                }
              }}
              className={cn(
                "rounded px-0.5 font-medium hover:underline",
                isSelf
                  ? "bg-brand/20 text-brand"
                  : "bg-bg-hover text-content",
              )}
            >
              {segment.value}
            </button>
          );
        }
        if (segment.accessible && segment.channelId) {
          return (
            <button
              key={`channel-${index}`}
              type="button"
              onClick={() => {
                void selectChannel(segment.channelId!);
                selectUiChannel(segment.channelId!);
              }}
              className="rounded px-0.5 font-medium text-brand hover:underline"
            >
              {segment.value}
            </button>
          );
        }
        return (
          <span
            key={`channel-${index}`}
            className="rounded px-0.5 text-content-faint line-through"
          >
            {segment.value}
          </span>
        );
      })}
    </span>
  );
}
