import { createHash } from "node:crypto";
import {
  LISTENING_ARTWORK_PREFIX,
  LISTENING_LIMITS,
  type ListeningActivityInput,
  type ListeningDTO,
  type ListeningUpdatedEvent,
  SOCKET_EVENTS,
} from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { redis } from "../../lib/redis.js";
import { emitToUser } from "../../websocket/emitter.js";
import * as redisPresence from "../../websocket/presence.js";
import { canSeeListening, listListeningViewerIds } from "../dm/privacy.resolver.js";

/**
 * What someone is listening to lives in Redis only, for a few minutes at a time.
 * It is never written to the database, and it disappears when they go offline.
 */
const key = (userId: string) => `orrbit:listening:${userId}`;
/** Covers by content id, kept a little longer than the activity that points at them. */
const artworkKey = (id: string) => `orrbit:listening-art:${id}`;
const ARTWORK_TTL_SECONDS = LISTENING_LIMITS.TTL_SECONDS * 2;
/** New covers per person and window: a playlist skip is fine, an image host is not. */
const ARTWORK_UPLOADS = { limit: 40, windowSeconds: 10 * 60 };

/** Stores a cover sent with an update and returns its id, or null when it is not usable. */
async function storeArtwork(userId: string, dataUrl: string): Promise<string | null> {
  const bytes = Buffer.from(dataUrl.slice(LISTENING_ARTWORK_PREFIX.length), "base64");
  // A JPEG starts with FF D8 FF; anything else is not a cover from the helper.
  if (
    bytes.length < 4 ||
    bytes.length > LISTENING_LIMITS.ARTWORK_MAX_BYTES ||
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes[2] !== 0xff
  ) {
    return null;
  }
  const id = createHash("sha256").update(bytes).digest("hex").slice(0, 32);
  // Already there (same album, or someone else playing it): just keep it alive.
  if (await redis.expire(artworkKey(id), ARTWORK_TTL_SECONDS)) return id;
  try {
    await enforceRateLimit(
      rateLimitKey("listening-art", userId),
      ARTWORK_UPLOADS.limit,
      ARTWORK_UPLOADS.windowSeconds,
    );
  } catch {
    return null;
  }
  await redis.set(artworkKey(id), bytes.toString("base64"), "EX", ARTWORK_TTL_SECONDS);
  return id;
}

/** A cover as a data URL, for anyone signed in who was given its id. */
export async function getListeningArtwork(id: string): Promise<string | null> {
  const base64 = await redis.get(artworkKey(id));
  return base64 ? `${LISTENING_ARTWORK_PREFIX}${base64}` : null;
}

interface Stored extends Omit<ListeningDTO, "positionMs"> {
  trackKey: string;
  /** Where a paused track stopped. */
  pausedAtMs?: number | null;
}

/** Players and the network add a little jitter: only move the bar for a real jump. */
const RESYNC_THRESHOLD_MS = 1_500;

function trackKeyOf(input: ListeningActivityInput): string {
  return [input.appKey, input.title, input.artist, input.album].join("\u0000");
}

/** The stored activity with its position as of `now`, for whoever receives it. */
function publicView(stored: Stored, now = Date.now()): ListeningDTO {
  const { trackKey: _trackKey, pausedAtMs, ...rest } = stored;
  // Activity stored before covers existed has no id.
  const dto = { ...rest, artworkId: rest.artworkId ?? null };
  const paused = stored.paused === true;
  let positionMs: number | null = null;
  if (paused && typeof pausedAtMs === "number") positionMs = pausedAtMs;
  else if (!paused && stored.startedAt) positionMs = now - Date.parse(stored.startedAt);
  if (positionMs !== null) {
    positionMs = Math.max(0, Math.round(positionMs));
    if (stored.durationMs) positionMs = Math.min(positionMs, stored.durationMs);
  }
  return { ...dto, paused, positionMs };
}

async function read(userId: string): Promise<Stored | null> {
  const raw = await redis.get(key(userId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Stored;
  } catch {
    return null;
  }
}

async function isInvisible(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { presenceStatus: true },
  });
  return user?.presenceStatus === "invisible";
}

async function broadcast(userId: string, listening: ListeningDTO | null): Promise<void> {
  const payload: ListeningUpdatedEvent = { userId, listening };
  const viewers =
    listening && (await isInvisible(userId)) ? [userId] : await listListeningViewerIds(userId);
  for (const viewerId of viewers) emitToUser(viewerId, SOCKET_EVENTS.LISTENING_UPDATED, payload);
}

export async function setListening(
  userId: string,
  input: ListeningActivityInput,
): Promise<ListeningDTO> {
  const now = Date.now();
  const previous = await read(userId);
  const trackKey = trackKeyOf(input);
  const sameTrack = previous?.trackKey === trackKey;

  const wasPaused = sameTrack && previous?.paused === true;
  const previousStart = sameTrack && previous?.startedAt ? Date.parse(previous.startedAt) : NaN;
  // Where the track was a moment ago according to what we already had.
  const previousPosition =
    wasPaused && typeof previous?.pausedAtMs === "number"
      ? previous.pausedAtMs
      : Number.isFinite(previousStart)
        ? now - previousStart
        : null;
  const position = input.positionMs ?? previousPosition;

  let startedAt: string | null = null;
  let pausedAtMs: number | null = null;
  if (position !== null) {
    const start = now - position;
    // Keep the first value while it still agrees, so the bar does not jitter.
    const keep =
      !wasPaused &&
      !input.paused &&
      Number.isFinite(previousStart) &&
      Math.abs(previousStart - start) < RESYNC_THRESHOLD_MS;
    startedAt = new Date(keep ? previousStart : start).toISOString();
    if (input.paused) pausedAtMs = Math.max(0, Math.round(position));
  }

  let artworkId: string | null = null;
  if (typeof input.artwork === "string") {
    artworkId = await storeArtwork(userId, input.artwork);
  } else if (input.artwork === undefined && sameTrack && previous?.artworkId) {
    // Same track, cover sent before: keep it (and keep it alive).
    if (await redis.expire(artworkKey(previous.artworkId), ARTWORK_TTL_SECONDS)) {
      artworkId = previous.artworkId;
    }
  }

  const stored: Stored = {
    trackKey,
    appKey: input.appKey,
    appName: input.appName,
    title: input.title,
    artist: input.artist,
    album: input.album,
    durationMs: input.durationMs,
    startedAt,
    paused: input.paused === true,
    pausedAtMs,
    artworkId,
    updatedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + LISTENING_LIMITS.TTL_SECONDS * 1000).toISOString(),
  };
  await redis.set(key(userId), JSON.stringify(stored), "EX", LISTENING_LIMITS.TTL_SECONDS);
  const dto = publicView(stored);
  await broadcast(userId, dto);
  return dto;
}

export async function clearListening(userId: string): Promise<void> {
  const removed = await redis.del(key(userId));
  if (removed > 0) await broadcast(userId, null);
}

/** Going invisible hides it from everyone else at once; the owner keeps seeing it. */
export async function hideListeningFromOthers(userId: string): Promise<void> {
  if (!(await read(userId))) return;
  const payload: ListeningUpdatedEvent = { userId, listening: null };
  for (const viewerId of await listListeningViewerIds(userId)) {
    if (viewerId !== userId) emitToUser(viewerId, SOCKET_EVENTS.LISTENING_UPDATED, payload);
  }
}

/** Shows it again to everyone allowed, e.g. when coming back from invisible. */
export async function republishListening(userId: string): Promise<void> {
  const stored = await read(userId);
  if (stored) await broadcast(userId, publicView(stored));
}

export async function getListening(
  viewerId: string,
  subjectId: string,
): Promise<ListeningDTO | null> {
  const stored = await read(subjectId);
  if (!stored) return null;
  if (viewerId !== subjectId) {
    if (!(await redisPresence.isConnected(subjectId))) return null;
    if (await isInvisible(subjectId)) return null;
    if (!(await canSeeListening(viewerId, subjectId))) return null;
  }
  return publicView(stored);
}

export async function lookupListening(
  viewerId: string,
  userIds: string[],
): Promise<Record<string, ListeningDTO>> {
  const unique = [...new Set(userIds)];
  const raws = await redis.mget(unique.map(key));
  const result: Record<string, ListeningDTO> = {};
  await Promise.all(
    unique.map(async (subjectId, index) => {
      if (!raws[index]) return;
      const listening = await getListening(viewerId, subjectId);
      if (listening) result[subjectId] = listening;
    }),
  );
  return result;
}
