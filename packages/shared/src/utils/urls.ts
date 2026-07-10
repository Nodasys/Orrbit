const URL_REGEX = /https?:\/\/[^\s<>"')\]]+/gi;

export function extractUrls(text: string, limit = 2): string[] {
  const matches = text.match(URL_REGEX) ?? [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of matches) {
    const trimmed = raw.replace(/[),.!?;:]+$/, "");
    try {
      const url = new URL(trimmed);
      if (url.protocol !== "http:" && url.protocol !== "https:") continue;
      const key = url.toString();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(key);
      if (result.length >= limit) break;
    } catch {
      /* ignore invalid URLs */
    }
  }
  return result;
}

export function isSafeExternalUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function splitTextWithUrls(text: string): Array<{ type: "text" | "url"; value: string }> {
  const segments: Array<{ type: "text" | "url"; value: string }> = [];
  let lastIndex = 0;
  const regex = new RegExp(URL_REGEX.source, "gi");
  for (const match of text.matchAll(regex)) {
    const index = match.index ?? 0;
    const raw = match[0].replace(/[),.!?;:]+$/, "");
    if (!isSafeExternalUrl(raw)) continue;
    if (index > lastIndex) {
      segments.push({ type: "text", value: text.slice(lastIndex, index) });
    }
    segments.push({ type: "url", value: raw });
    lastIndex = index + match[0].length;
  }
  if (lastIndex < text.length) {
    segments.push({ type: "text", value: text.slice(lastIndex) });
  }
  return segments.length > 0 ? segments : [{ type: "text", value: text }];
}
