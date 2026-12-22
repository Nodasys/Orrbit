import { LISTENING_LIMITS, type ListeningActivityInput } from "@orrbit/shared";
import type { MediaSessionSnapshot } from "../../../preload/bridge-types.js";
import { identifyMediaApp, isMediaAppAllowed } from "./media-apps.js";

export interface ListeningChoices {
  listeningShareEnabled: boolean;
  listeningIgnoreVideos: boolean;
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

/** The one thing to share right now, or null. Applies every choice the person made. */
export function pickListening(
  sessions: MediaSessionSnapshot[],
  choices: ListeningChoices,
): ListeningActivityInput | null {
  if (!choices.listeningShareEnabled) return null;
  const session = sessions.find((candidate) => sessionVerdict(candidate, choices) === null);
  if (!session) return null;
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
  };
}

export function sameTrack(a: ListeningActivityInput | null, b: ListeningActivityInput | null) {
  if (!a || !b) return a === b;
  return (
    a.appKey === b.appKey && a.title === b.title && a.artist === b.artist && a.album === b.album
  );
}

/** 0–1 progress for a track that started at `startedAt`, or null when unknown. */
export function listeningProgress(
  startedAt: string | null,
  durationMs: number | null,
  now = Date.now(),
): number | null {
  if (!startedAt || !durationMs) return null;
  const started = Date.parse(startedAt);
  if (!Number.isFinite(started)) return null;
  return Math.min(1, Math.max(0, (now - started) / durationMs));
}

export function formatTrackTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
