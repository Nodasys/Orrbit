import { LISTENING_LIMITS, type ListeningActivityInput, type ListeningDTO } from "@orrbit/shared";
import type { MediaSessionSnapshot } from "../../../preload/bridge-types.js";
import { identifyMediaApp, isMediaAppAllowed } from "./media-apps.js";

export interface ListeningChoices {
  listeningShareEnabled: boolean;
  listeningIgnoreVideos: boolean;
  /** Missing counts as on: covers come with the track unless switched off. */
  listeningShareArtwork?: boolean;
  listeningApps: Record<string, boolean>;
}

/** Why a session on this computer is, or is not, shared. Shown in settings. */
export type SessionVerdict = "shared" | "off" | "app-blocked" | "video" | "not-playing" | "other";

export function sessionVerdict(
  session: MediaSessionSnapshot,
  choices: ListeningChoices,
): Exclude<SessionVerdict, "shared" | "other"> | null {
  if (!choices.listeningShareEnabled) return "off";
  if (
    !isMediaAppAllowed(identifyMediaApp(session.appId, session.processName), choices.listeningApps)
  ) {
    return "app-blocked";
  }
  if (choices.listeningIgnoreVideos && session.isVideo) return "video";
  if (session.status !== "playing") return "not-playing";
  return null;
}

function toActivity(
  session: MediaSessionSnapshot,
  paused: boolean,
  choices: ListeningChoices,
): ListeningActivityInput {
  const app = identifyMediaApp(session.appId, session.processName);
  const clip = (value: string) => value.trim().slice(0, LISTENING_LIMITS.TEXT_MAX);
  return {
    appKey: app.key,
    appName: app.name.slice(0, LISTENING_LIMITS.APP_NAME_MAX),
    title: clip(session.title),
    artist: clip(session.artist),
    // Players often repeat the title as album name for singles: that says nothing.
    album: session.album.trim() === session.title.trim() ? "" : clip(session.album),
    durationMs: session.durationMs,
    positionMs: session.positionMs,
    paused,
    artwork: choices.listeningShareArtwork === false ? null : (session.artwork ?? null),
  };
}

/**
 * The one thing to share right now, or null. Applies every choice the person made.
 * A track that was being shared and is now paused stays, marked as paused.
 */
export function pickListening(
  sessions: MediaSessionSnapshot[],
  choices: ListeningChoices,
  current: ListeningActivityInput | null = null,
): ListeningActivityInput | null {
  if (!choices.listeningShareEnabled) return null;
  const playing = sessions.find((candidate) => sessionVerdict(candidate, choices) === null);
  if (playing) return toActivity(playing, false, choices);
  if (!current) return null;
  for (const session of sessions) {
    if (session.status !== "paused") continue;
    const verdict = sessionVerdict({ ...session, status: "playing" }, choices);
    if (verdict !== null) continue;
    const activity = toActivity(session, true, choices);
    if (sameTrack(activity, current)) return activity;
  }
  return null;
}

export function sameTrack(a: ListeningActivityInput | null, b: ListeningActivityInput | null) {
  if (!a || !b) return a === b;
  return (
    a.appKey === b.appKey && a.title === b.title && a.artist === b.artist && a.album === b.album
  );
}

/** What a viewer holds: the server's answer and when it arrived on this computer. */
export type LiveListening = ListeningDTO & { receivedAt: number };

/**
 * Where the track is now, in ms, or null when unknown. Counted from when the
 * answer arrived here, so a viewer's clock being off does not shift it.
 */
export function listeningPosition(listening: LiveListening, now = Date.now()): number | null {
  const { durationMs } = listening;
  let position: number | null = null;
  if (typeof listening.positionMs === "number") {
    position = listening.paused
      ? listening.positionMs
      : listening.positionMs + Math.max(0, now - listening.receivedAt);
  } else if (listening.startedAt) {
    const started = Date.parse(listening.startedAt);
    if (Number.isFinite(started)) position = now - started;
  }
  if (position === null) return null;
  return Math.max(0, durationMs ? Math.min(durationMs, position) : position);
}

/** 0–1 progress, or null when unknown. */
export function listeningProgress(listening: LiveListening, now = Date.now()): number | null {
  if (!listening.durationMs) return null;
  const position = listeningPosition(listening, now);
  return position === null ? null : position / listening.durationMs;
}

export function formatTrackTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
