import { QUICK_REACTION_EMOJIS } from "@orrbit/shared";
import { api } from "./api.js";

const MAX_RECENT = 16;
let cache: string[] | null = null;
let inflight: Promise<string[]> | null = null;
const listeners = new Set<(emojis: string[]) => void>();

function notify(emojis: string[]) {
  for (const listener of listeners) listener(emojis);
}

export function getCachedRecentEmojis(): string[] {
  return cache ?? [...QUICK_REACTION_EMOJIS];
}

export function subscribeRecentEmojis(listener: (emojis: string[]) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function loadRecentEmojis(force = false): Promise<string[]> {
  if (cache && !force) return cache;
  if (inflight && !force) return inflight;
  inflight = api
    .getUserEmojiUsage()
    .then((result) => {
      const recent = result.usage.length
        ? result.usage.map((item) => item.emoji).slice(0, MAX_RECENT)
        : [...QUICK_REACTION_EMOJIS];
      cache = recent;
      notify(recent);
      return recent;
    })
    .catch(() => {
      const fallback = [...QUICK_REACTION_EMOJIS];
      cache = fallback;
      return fallback;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Optimistically bump a used emoji to the front of the local recent list. */
export function rememberEmojiUsage(emoji: string): void {
  const next = [
    emoji,
    ...(cache ?? [...QUICK_REACTION_EMOJIS]).filter((item) => item !== emoji),
  ].slice(0, MAX_RECENT);
  cache = next;
  notify(next);
}
