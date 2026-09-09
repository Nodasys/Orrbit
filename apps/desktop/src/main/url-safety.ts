const BLOCKED_PROTOCOLS = new Set([
  "javascript:",
  "file:",
  "data:",
  "blob:",
  "vbscript:",
  "about:",
  "orrbit:",
]);

/** Only http(s) URLs may ever reach shell.openExternal. Pure — no Electron import. */
export function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (BLOCKED_PROTOCOLS.has(parsed.protocol)) return false;
    // Reject embedded credentials (userinfo) — phishing / SSRF footgun.
    if (parsed.username || parsed.password) return false;
    return true;
  } catch {
    return false;
  }
}
