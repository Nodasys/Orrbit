const EMOJI_MAX_LENGTH = 32;
const EMOJI_MAX_CODEPOINTS = 8;
const HTML_PATTERN = /<[^>]*>/;

const EMOJI_PATTERN =
  /^(?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?)*[\u{1F3FB}-\u{1F3FF}]?)+$/u;

export const QUICK_REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🎉"] as const;

export const EMOJI_SKIN_TONES = [
  "default",
  "light",
  "medium_light",
  "medium",
  "medium_dark",
  "dark",
] as const;

export type EmojiSkinTone = (typeof EMOJI_SKIN_TONES)[number];

const SKIN_TONE_MODIFIERS: Record<Exclude<EmojiSkinTone, "default">, string> = {
  light: "\u{1F3FB}",
  medium_light: "\u{1F3FC}",
  medium: "\u{1F3FD}",
  medium_dark: "\u{1F3FE}",
  dark: "\u{1F3FF}",
};

export function emojiToUnified(value: string): string {
  const codepoints: string[] = [];
  for (const char of value) {
    const cp = char.codePointAt(0);
    if (cp !== undefined) codepoints.push(cp.toString(16));
  }
  return codepoints.join("-").toLowerCase();
}

export function isValidReactionEmoji(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > EMOJI_MAX_LENGTH) return false;
  if (HTML_PATTERN.test(trimmed)) return false;
  const codepoints = [...trimmed];
  if (codepoints.length > EMOJI_MAX_CODEPOINTS) return false;
  return EMOJI_PATTERN.test(trimmed);
}

export function normalizeReactionEmoji(
  value: string,
): { emoji: string; emojiUnified: string } | null {
  const trimmed = value.trim();
  if (!isValidReactionEmoji(trimmed)) return null;
  return { emoji: trimmed, emojiUnified: emojiToUnified(trimmed) };
}

export function applySkinTone(baseEmoji: string, tone: EmojiSkinTone): string {
  if (tone === "default") return baseEmoji;
  const modifier = SKIN_TONE_MODIFIERS[tone];
  const withoutTone = baseEmoji.replace(/[\u{1F3FB}-\u{1F3FF}]/u, "");
  return `${withoutTone}${modifier}`;
}

export function excerptMessageContent(content: string, maxLength = 120): string {
  const singleLine = content.replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxLength) return singleLine;
  return `${singleLine.slice(0, maxLength - 1)}…`;
}
