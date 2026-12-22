import { stripMarkdown } from "./markdown.js";

/** Spoiler markup: prefer `[spoiler]…[/spoiler]`; still parse legacy `||…||`. */

const TAG_OPEN = "[spoiler]";
const TAG_CLOSE = "[/spoiler]";
const LEGACY_RE = /\|\|([\s\S]*?)\|\|/g;
const TAG_RE = /\[spoiler\]([\s\S]*?)\[\/spoiler\]/gi;

function redactWith(re: RegExp, text: string, placeholder: string): string {
  return text.replace(re, placeholder);
}

/** Redact spoiler segments for previews / notifications / search snippets. */
export function redactSpoilers(text: string, placeholder = "[spoiler]"): string {
  return redactWith(LEGACY_RE, redactWith(TAG_RE, text, placeholder), placeholder);
}

export type SpoilerSegment = { type: "text"; value: string } | { type: "spoiler"; value: string };

type Match = { index: number; length: number; value: string };

function collectMatches(text: string): Match[] {
  const matches: Match[] = [];
  for (const re of [TAG_RE, LEGACY_RE]) {
    re.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      matches.push({
        index: match.index,
        length: match[0].length,
        value: match[1] ?? "",
      });
    }
  }
  matches.sort((a, b) => a.index - b.index || b.length - a.length);
  const filtered: Match[] = [];
  let cursor = 0;
  for (const item of matches) {
    if (item.index < cursor) continue;
    filtered.push(item);
    cursor = item.index + item.length;
  }
  return filtered;
}

/** Split content into plain + spoiler segments. Unclosed markers stay plain text. */
export function parseSpoilerSegments(text: string): SpoilerSegment[] {
  const segments: SpoilerSegment[] = [];
  const matches = collectMatches(text);
  let last = 0;
  for (const match of matches) {
    if (match.index > last) {
      segments.push({ type: "text", value: text.slice(last, match.index) });
    }
    segments.push({ type: "spoiler", value: match.value });
    last = match.index + match.length;
  }
  if (last < text.length) {
    segments.push({ type: "text", value: text.slice(last) });
  }
  if (segments.length === 0) {
    segments.push({ type: "text", value: text });
  }
  return segments;
}

export function wrapAsSpoiler(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  if (
    (trimmed.startsWith(TAG_OPEN) && trimmed.endsWith(TAG_CLOSE)) ||
    (trimmed.startsWith("||") && trimmed.endsWith("||"))
  ) {
    return text;
  }
  return `${TAG_OPEN}${trimmed}${TAG_CLOSE}`;
}

/** Apply spoiler ranges to plain composer text (ranges must be non-overlapping). */
export function applySpoilerRanges(
  text: string,
  ranges: Array<{ start: number; end: number }>,
): string {
  const sorted = [...ranges]
    .filter((range) => range.start >= 0 && range.end > range.start && range.end <= text.length)
    .sort((a, b) => b.start - a.start);
  let result = text;
  for (const range of sorted) {
    const inner = result.slice(range.start, range.end);
    const wrapped = wrapAsSpoiler(inner);
    if (!wrapped) continue;
    result = `${result.slice(0, range.start)}${wrapped}${result.slice(range.end)}`;
  }
  return result;
}

/** True when content is empty or only blank/empty spoiler markup. */
export function isBlankMessageContent(text: string): boolean {
  const plain = text
    .replace(/\[spoiler\]([\s\S]*?)\[\/spoiler\]/gi, "$1")
    .replace(/\|\|([\s\S]*?)\|\|/g, "$1")
    .trim();
  return plain.length === 0;
}

export function excerptForSnapshot(text: string, maxLen: number): string {
  const redacted = previewText(text).replace(/\s+/g, " ").trim();
  if (redacted.length <= maxLen) return redacted;
  return `${redacted.slice(0, Math.max(0, maxLen - 1))}…`;
}

/** What a preview, notification or quoted reply shows: no spoiler text and no Markdown markers. */
export function previewText(text: string): string {
  return stripMarkdown(redactSpoilers(text));
}
