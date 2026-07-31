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

export function normalizeInstanceUrl(
  raw: string,
  allowInsecureRemote = false,
): { baseUrl: string; apiBaseUrl: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return null;
  }

  try {
    const explicitProtocol = /^https?:\/\//i.test(trimmed);
    const url = new URL(
      explicitProtocol ? trimmed : `${allowInsecureRemote ? "http" : "https"}://${trimmed}`,
    );
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      url.protocol !== "https:" &&
      !(url.protocol === "http:" && (local || allowInsecureRemote))
    ) {
      return null;
    }
    if (!url.hostname || url.username || url.password || url.search || url.hash) return null;
    if (!explicitProtocol && local) url.protocol = "http:";

    const baseUrl = `${url.protocol}//${url.host}`;
    const pathname = url.pathname.replace(/\/+$/, "");
    const apiBaseUrl = pathname.endsWith("/api")
      ? `${baseUrl}${pathname}`
      : pathname
        ? `${baseUrl}${pathname}/api`
        : `${baseUrl}/api`;
    return { baseUrl, apiBaseUrl };
  } catch {
    return null;
  }
}

export function buildWorkspaceInviteUrl(instanceBaseUrl: string, code: string): string {
  const instance = normalizeInstanceUrl(instanceBaseUrl);
  if (!instance || !/^[A-Za-z0-9_-]{8,128}$/.test(code)) {
    throw new Error("Invalid Orrbit invitation URL");
  }
  return `${instance.baseUrl}/invite/${encodeURIComponent(code)}`;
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
