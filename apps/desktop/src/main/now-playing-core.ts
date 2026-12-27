import type { MediaSessionSnapshot } from "../preload/bridge-types.js";

const MAX_SESSIONS = 12;
const MAX_TEXT = 300;
const MAX_MS = 24 * 60 * 60 * 1000;
/** The helper sends 128 px JPEGs of a few KB; anything far bigger is not one of them. */
const MAX_ARTWORK_CHARS = 40_000;

/** The helper's base64 JPEG → data URL, or null. */
function artwork(value: unknown): string | null {
  if (typeof value !== "string" || value.length < 8 || value.length > MAX_ARTWORK_CHARS) {
    return null;
  }
  // Every JPEG starts with FF D8 FF, which is "/9j/" in base64.
  if (!value.startsWith("/9j/") || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  return `data:image/jpeg;base64,${value}`;
}

function text(value: unknown, max = MAX_TEXT): string {
  return typeof value === "string"
    ? value
        .replace(/[\u0000-\u001f]/g, " ")
        .trim()
        .slice(0, max)
    : "";
}

function millis(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= MAX_MS
    ? Math.round(value)
    : null;
}

// Windows GlobalSystemMediaTransportControlsSessionPlaybackStatus values.
function status(value: unknown): MediaSessionSnapshot["status"] {
  if (value === 4) return "playing";
  if (value === 5) return "paused";
  if (value === 3 || value === 0) return "stopped";
  return "other";
}

/** One line from the PowerShell watcher → sessions, or null when the line is not usable. */
export function parseMediaSessions(line: string): MediaSessionSnapshot[] | null {
  if (line.length > 200_000) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  // PowerShell 5 may unwrap a one-item array.
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : null;
  if (!list) return null;
  const sessions: MediaSessionSnapshot[] = [];
  for (const item of list.slice(0, MAX_SESSIONS)) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const title = text(entry.title);
    const appId = text(entry.app, 200);
    if (!title || !appId) continue;
    const durationMs = millis(entry.end);
    const position = typeof entry.pos === "number" && entry.pos >= 0 ? Math.round(entry.pos) : null;
    sessions.push({
      appId,
      processName: text(entry.proc, 60),
      title,
      artist: text(entry.artist),
      album: text(entry.album),
      status: status(entry.status),
      // MediaPlaybackType.Video
      isVideo: entry.type === 2,
      durationMs,
      positionMs:
        durationMs !== null && position !== null && position <= durationMs ? position : null,
      artwork: artwork(entry.art),
    });
  }
  return sessions;
}
