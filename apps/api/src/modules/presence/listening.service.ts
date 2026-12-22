import {
  LISTENING_LIMITS,
  type ListeningActivityInput,
  type ListeningDTO,
  type ListeningUpdatedEvent,
  SOCKET_EVENTS,
} from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { emitToUser } from "../../websocket/emitter.js";
import * as redisPresence from "../../websocket/presence.js";
import { canSeeListening, listListeningViewerIds } from "../dm/privacy.resolver.js";

/**
 * What someone is listening to lives in Redis only, for a few minutes at a time.
 * It is never written to the database, and it disappears when they go offline.
 */
const key = (userId: string) => `orrbit:listening:${userId}`;

interface Stored extends ListeningDTO {
  trackKey: string;
}

function trackKeyOf(input: ListeningActivityInput): string {
  return [input.appKey, input.title, input.artist, input.album].join("\u0000");
}

function publicView(stored: Stored): ListeningDTO {
  const { trackKey: _trackKey, ...dto } = stored;
  return dto;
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

  let startedAt: string | null = null;
  if (input.positionMs !== null) {
    const start = now - input.positionMs;
    const previousStart = sameTrack && previous?.startedAt ? Date.parse(previous.startedAt) : NaN;
    // Small drifts between players and clocks would make the bar jump: keep the first value.
    startedAt = new Date(
      Number.isFinite(previousStart) && Math.abs(previousStart - start) < 4_000
        ? previousStart
        : start,
    ).toISOString();
  } else if (sameTrack) {
    startedAt = previous?.startedAt ?? null;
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
