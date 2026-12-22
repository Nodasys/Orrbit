import {
  type MarkdownInline,
  type MessageChannelReferenceDTO,
  type MessageMentionDTO,
  parseMarkdown,
  parseSpoilerSegments,
  wrapAsSpoiler,
} from "@orrbit/shared";
import { useMemo } from "react";
import { cn } from "../../lib/cn.js";
import { useChatStore } from "../../store/chat.js";
import { useSettingsStore } from "../../store/settings.js";
import { useUiStore } from "../../store/ui.js";
import { profileAnchorFromEvent, useUserProfileStore } from "../../store/userProfile.js";
import { SpoilerReveal, SpoilerText } from "../media/SpoilerText.js";
import { LinkifiedText } from "./LinkifiedText.js";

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
          <SpoilerText key={`${keyPrefix}-s-${index}`} content={wrapAsSpoiler(segment.value)} />
        ),
      )}
    </>
  );
}

function RichText({
  content,
  mentions = [],
  channelReferences = [],
  currentUserId,
}: Omit<MessageContentProps, "className">) {
  const selectChannel = useChatStore((state) => state.selectChannel);
  const selectUiChannel = useUiStore((state) => state.selectChannel);
  const openProfile = useUserProfileStore((state) => state.openProfile);

  const segments = useMemo(
    () => buildSegments(content, mentions, channelReferences),
    [content, mentions, channelReferences],
  );

  return (
    <>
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
                isSelf ? "bg-brand/20 text-brand" : "bg-bg-hover text-content",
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
          <span key={`channel-${index}`} className="rounded px-0.5 text-content-faint line-through">
            {segment.value}
          </span>
        );
      })}
    </>
  );
}

interface InlineProps extends Omit<MessageContentProps, "content" | "className"> {
  nodes: MarkdownInline[];
}

function InlineNodes({ nodes, ...context }: InlineProps) {
  return (
    <>
      {nodes.map((node, index) => {
        const key = `${node.type}-${index}`;
        switch (node.type) {
          case "text":
            return <RichText key={key} content={node.value} {...context} />;
          case "code":
            return (
              <code
                key={key}
                className="rounded bg-bg-hover px-1 py-px font-mono text-[0.86em] text-content"
              >
                {node.value}
              </code>
            );
          case "bold":
            return (
              <strong key={key} className="font-semibold text-content">
                <InlineNodes nodes={node.children} {...context} />
              </strong>
            );
          case "italic":
            return (
              <em key={key}>
                <InlineNodes nodes={node.children} {...context} />
              </em>
            );
          case "underline":
            return (
              <u key={key} className="underline-offset-2">
                <InlineNodes nodes={node.children} {...context} />
              </u>
            );
          case "strike":
            return (
              <s key={key}>
                <InlineNodes nodes={node.children} {...context} />
              </s>
            );
          case "spoiler":
            return (
              <SpoilerReveal key={key}>
                <InlineNodes nodes={node.children} {...context} />
              </SpoilerReveal>
            );
          default:
            return null;
        }
      })}
    </>
  );
}

/**
 * Message text with mentions, channel links, addresses, spoilers and — unless the reader turned
 * it off — Markdown. Blocks are spans so the text can sit inside a paragraph.
 */
export function MessageContent({ content, className, ...context }: MessageContentProps) {
  const markdown = useSettingsStore(
    (state) => state.preferenceDocument.textMedia.markdownRendering !== false,
  );
  const blocks = useMemo(() => (markdown ? parseMarkdown(content) : null), [markdown, content]);

  if (!blocks) {
    return (
      <span className={className}>
        <RichText content={content} {...context} />
      </span>
    );
  }

  return (
    <span className={className}>
      {blocks.map((block, index) => {
        const key = `${block.type}-${index}`;
        if (block.type === "codeBlock") {
          return (
            <span
              key={key}
              className="my-1 block overflow-x-auto whitespace-pre rounded-lg border border-border-subtle bg-bg-hover/60 px-3 py-2 font-mono text-[12.5px] leading-relaxed text-content"
            >
              <code data-language={block.language ?? undefined}>{block.value}</code>
            </span>
          );
        }
        if (block.type === "list") {
          return (
            <span key={key} className="my-0.5 block">
              {block.items.map((item, itemIndex) => (
                <span key={`${key}-${itemIndex}`} className="flex gap-2 pl-1">
                  <span
                    aria-hidden
                    className="shrink-0 select-none text-right tabular-nums text-content-faint"
                    style={{ minWidth: block.ordered ? "1.4em" : "0.6em" }}
                  >
                    {block.ordered ? `${block.start + itemIndex}.` : "•"}
                  </span>
                  <span className="min-w-0">
                    <InlineNodes nodes={item} {...context} />
                  </span>
                </span>
              ))}
            </span>
          );
        }
        if (block.type === "quote") {
          return (
            <span
              key={key}
              className="my-0.5 block border-l-[3px] border-content-faint/40 pl-2.5 text-content-muted"
            >
              <InlineNodes nodes={block.children} {...context} />
            </span>
          );
        }
        return <InlineNodes key={key} nodes={block.children} {...context} />;
      })}
    </span>
  );
}
