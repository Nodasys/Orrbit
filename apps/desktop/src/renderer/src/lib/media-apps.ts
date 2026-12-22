export type MediaAppKind = "music" | "browser" | "other";

export interface MediaApp {
  /** Stable id saved in settings and sent with the activity, e.g. "spotify". */
  key: string;
  name: string;
  kind: MediaAppKind;
}

const KNOWN: Array<{ pattern: RegExp } & MediaApp> = [
  { pattern: /spotify/i, key: "spotify", name: "Spotify", kind: "music" },
  { pattern: /deezer/i, key: "deezer", name: "Deezer", kind: "music" },
  {
    pattern: /applemusic|apple\.?music|itunes/i,
    key: "apple-music",
    name: "Apple Music",
    kind: "music",
  },
  { pattern: /tidal/i, key: "tidal", name: "TIDAL", kind: "music" },
  { pattern: /amazon.?music/i, key: "amazon-music", name: "Amazon Music", kind: "music" },
  { pattern: /qobuz/i, key: "qobuz", name: "Qobuz", kind: "music" },
  {
    pattern: /youtube.?music|ytmdesktop|th-ch\.youtube-music/i,
    key: "youtube-music",
    name: "YouTube Music",
    kind: "music",
  },
  { pattern: /soundcloud/i, key: "soundcloud", name: "SoundCloud", kind: "music" },
  {
    pattern: /zunemusic|microsoft\.media\.player/i,
    key: "media-player",
    name: "Media Player",
    kind: "music",
  },
  { pattern: /foobar/i, key: "foobar2000", name: "foobar2000", kind: "music" },
  { pattern: /musicbee/i, key: "musicbee", name: "MusicBee", kind: "music" },
  { pattern: /aimp/i, key: "aimp", name: "AIMP", kind: "music" },
  { pattern: /winamp/i, key: "winamp", name: "Winamp", kind: "music" },
  { pattern: /cider/i, key: "cider", name: "Cider", kind: "music" },
  { pattern: /vlc/i, key: "vlc", name: "VLC", kind: "other" },
  { pattern: /msedge|microsoftedge/i, key: "edge", name: "Microsoft Edge", kind: "browser" },
  { pattern: /opera/i, key: "opera", name: "Opera", kind: "browser" },
  { pattern: /brave/i, key: "brave", name: "Brave", kind: "browser" },
  { pattern: /vivaldi/i, key: "vivaldi", name: "Vivaldi", kind: "browser" },
  // Firefox registers under this fixed id.
  { pattern: /firefox|308046B0AF4A39CB/i, key: "firefox", name: "Firefox", kind: "browser" },
  { pattern: /chrome/i, key: "chrome", name: "Google Chrome", kind: "browser" },
];

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/\.exe$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/**
 * Names the player behind a Windows media session. The process name wins over the
 * Windows id: Spotify, for one, registers as a generic "Chromium.…" id.
 */
export function identifyMediaApp(appId: string, processName: string): MediaApp {
  for (const candidate of [processName, appId]) {
    if (!candidate) continue;
    const known = KNOWN.find((entry) => entry.pattern.test(candidate));
    if (known) return { key: known.key, name: known.name, kind: known.kind };
  }
  if (processName) {
    const key = slug(processName) || "app";
    return { key, name: processName.slice(0, 60), kind: "other" };
  }
  // Generic ids such as "Chromium.ABC…" say nothing useful about the player.
  const base = appId.split(/[!_.]/)[0] ?? appId;
  return {
    key: `app-${slug(base) || "unknown"}`.slice(0, 40),
    name: base.slice(0, 60) || "?",
    kind: "other",
  };
}

/** Music players are allowed until switched off; browsers and others wait for a yes. */
export function isMediaAppAllowed(app: MediaApp, choices: Record<string, boolean>): boolean {
  return choices[app.key] ?? app.kind === "music";
}
