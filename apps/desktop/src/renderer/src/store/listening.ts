import {
  LISTENING_LIMITS,
  type ListeningActivityInput,
  type ListeningUpdatedEvent,
  SOCKET_EVENTS,
} from "@orrbit/shared";
import { useEffect, useState } from "react";
import { create } from "zustand";
import type { NowPlayingState } from "../../../preload/bridge-types.js";
import { api } from "../lib/api.js";
import {
  type ListeningChoices,
  type LiveListening,
  pickListening,
  sameTrack,
} from "../lib/listening.js";
import { socketManager } from "../lib/socket.js";
import { useAuthStore } from "./auth.js";
import { useSettingsStore } from "./settings.js";

const LOOKUP_DEBOUNCE_MS = 150;
/** A lookup answer stays good this long; live events keep it current meanwhile. */
const LOOKUP_FRESH_MS = 60_000;
/** Just enough to fold a skip-skip-skip into one update. */
const PUBLISH_DEBOUNCE_MS = 300;
/** Between two tracks the player may briefly report nothing: do not blink off. */
const CLEAR_GRACE_MS = 4_000;
/** Further than this from where viewers think the track is: tell them (a seek). */
const RESYNC_THRESHOLD_MS = 2_500;
/** A track left paused this long stops being shown. */
const PAUSED_MAX_MS = 10 * 60_000;
const HEARTBEAT_MS = 2 * 60_000;

interface ListeningState {
  /** What other people (and you) are listening to, as the server allows you to see. */
  byUser: Record<string, LiveListening>;
  /** What Windows reports on this computer. Never leaves it unless chosen. */
  local: NowPlayingState;
  /** What this computer currently shares, null when nothing. */
  sharing: ListeningActivityInput | null;
  applyEvent: (event: ListeningUpdatedEvent) => void;
  request: (userIds: string[]) => void;
  reset: () => void;
}

const checkedAt = new Map<string, number>();
const pending = new Set<string>();
let lookupTimer: ReturnType<typeof setTimeout> | null = null;

async function runLookup(): Promise<void> {
  lookupTimer = null;
  const ids = [...pending];
  pending.clear();
  for (let index = 0; index < ids.length; index += LISTENING_LIMITS.LOOKUP_MAX) {
    const chunk = ids.slice(index, index + LISTENING_LIMITS.LOOKUP_MAX);
    try {
      const { listening } = await api.lookupListening(chunk);
      useListeningStore.setState((state) => {
        const byUser = { ...state.byUser };
        const receivedAt = Date.now();
        for (const id of chunk) {
          if (listening[id]) byUser[id] = { ...listening[id], receivedAt };
          else delete byUser[id];
        }
        return { byUser };
      });
    } catch {
      // Try again on the next request for these people.
      for (const id of chunk) checkedAt.delete(id);
    }
  }
}

export const useListeningStore = create<ListeningState>((set) => ({
  byUser: {},
  local: { supported: false, running: false, sessions: [] },
  sharing: null,

  applyEvent({ userId, listening }) {
    checkedAt.set(userId, Date.now());
    set((state) => {
      const byUser = { ...state.byUser };
      if (listening) byUser[userId] = { ...listening, receivedAt: Date.now() };
      else delete byUser[userId];
      return { byUser };
    });
  },

  request(userIds) {
    const now = Date.now();
    for (const id of userIds) {
      const last = checkedAt.get(id);
      if (last !== undefined && now - last < LOOKUP_FRESH_MS) continue;
      checkedAt.set(id, now);
      pending.add(id);
    }
    if (pending.size > 0 && !lookupTimer) lookupTimer = setTimeout(runLookup, LOOKUP_DEBOUNCE_MS);
  },

  reset() {
    checkedAt.clear();
    pending.clear();
    set({ byUser: {} });
  },
}));

function isLive(
  listening: LiveListening | undefined,
  now = Date.now(),
): listening is LiveListening {
  return Boolean(listening && Date.parse(listening.expiresAt) > now);
}

/** What `userId` is listening to, fetched on first use and kept live. */
export function useListening(userId: string | null | undefined): LiveListening | null {
  const listening = useListeningStore((state) => (userId ? state.byUser[userId] : undefined));
  useEffect(() => {
    if (userId) useListeningStore.getState().request([userId]);
  }, [userId]);
  return isLive(listening) ? listening : null;
}

/* ── Covers ───────────────────────────────────────────────────────────────── */

/** Covers are content-addressed: once fetched, an id always shows the same picture. */
const MAX_COVERS = 200;
const covers = new Map<string, Promise<string | null>>();

function loadCover(id: string): Promise<string | null> {
  const known = covers.get(id);
  if (known) return known;
  const loading = api
    .getListeningArtwork(id)
    .then(({ artwork }) => artwork)
    .catch(() => {
      // Gone or unreachable: let a later render try again.
      covers.delete(id);
      return null;
    });
  if (covers.size >= MAX_COVERS) {
    const oldest = covers.keys().next().value;
    if (oldest !== undefined) covers.delete(oldest);
  }
  covers.set(id, loading);
  return loading;
}

/** The cover for `listening` as a data URL, or null while loading / when there is none. */
export function useListeningArtwork(artworkId: string | null | undefined): string | null {
  const [cover, setCover] = useState<{ id: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!artworkId) return;
    let alive = true;
    void loadCover(artworkId).then((url) => {
      if (alive) setCover({ id: artworkId, url });
    });
    return () => {
      alive = false;
    };
  }, [artworkId]);
  return artworkId && cover?.id === artworkId ? cover.url : null;
}

/* ── Publishing what plays on this computer ─────────────────────────────── */

function currentChoices(): ListeningChoices | null {
  const machine = useSettingsStore.getState().machine;
  if (!machine) return null;
  return {
    listeningShareEnabled: machine.listeningShareEnabled === true,
    listeningIgnoreVideos: machine.listeningIgnoreVideos !== false,
    listeningShareArtwork: machine.listeningShareArtwork !== false,
    listeningApps: machine.listeningApps ?? {},
  };
}

let publisherStarted = false;

/** Starts once per window: follows Windows, the person's choices, and the connection. */
export function startListeningPublisher(): () => void {
  const bridge = window.orrbit?.nowPlaying;
  if (publisherStarted) return () => undefined;
  publisherStarted = true;

  let publishTimer: ReturnType<typeof setTimeout> | null = null;
  let clearTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSentAt = 0;
  /** Where the shared track was when last sent, to notice seeks. */
  let sentPosition: number | null = null;
  let pausedSince: number | null = null;
  let localAt = Date.now();
  let sending = Promise.resolve();
  /** The cover the server holds for the shared track; resent only when it changes. */
  let sentCover: { track: ListeningActivityInput; artwork: string | null } | null = null;

  /** Position now, from Windows' last report plus the time since it came. */
  const positionNow = (activity: ListeningActivityInput, now = Date.now()) => {
    if (activity.positionMs === null) return null;
    const position = activity.paused ? activity.positionMs : activity.positionMs + (now - localAt);
    return Math.min(activity.durationMs ?? Number.POSITIVE_INFINITY, Math.max(0, position));
  };

  const expectedPosition = (sharing: ListeningActivityInput, now = Date.now()) => {
    if (sentPosition === null) return null;
    return sharing.paused ? sentPosition : sentPosition + (now - lastSentAt);
  };

  const send = (next: ListeningActivityInput | null) => {
    sending = sending.then(async () => {
      if (useAuthStore.getState().status !== "authenticated") return;
      try {
        const now = Date.now();
        const positionMs = next ? positionNow(next, now) : null;
        if (next) {
          const artwork = next.artwork ?? null;
          const known =
            sentCover && sameTrack(sentCover.track, next) && sentCover.artwork === artwork;
          // Left out, the server keeps the cover it has for this track.
          const { artwork: _artwork, ...rest } = next;
          await api.setListening(
            known ? { ...rest, positionMs } : { ...rest, positionMs, artwork },
          );
          sentCover = { track: next, artwork };
        } else {
          await api.clearListening();
          sentCover = null;
        }
        lastSentAt = now;
        sentPosition = positionMs;
        useListeningStore.setState({ sharing: next });
      } catch {
        // The heartbeat or the next change tries again.
      }
    });
  };

  const choose = () => {
    const choices = currentChoices();
    if (!choices) return null;
    const { local, sharing } = useListeningStore.getState();
    const candidate = pickListening(local.sessions, choices, sharing);
    if (!candidate?.paused) {
      pausedSince = null;
      return candidate;
    }
    pausedSince ??= Date.now();
    return Date.now() - pausedSince >= PAUSED_MAX_MS ? null : candidate;
  };

  const evaluate = (force = false) => {
    const choices = currentChoices();
    const candidate = choose();
    const sharing = useListeningStore.getState().sharing;

    if (!candidate) {
      if (publishTimer) clearTimeout(publishTimer);
      publishTimer = null;
      if (!sharing || clearTimer) return;
      // Switched off or paused for long: stop at once. Between tracks: wait a moment.
      const delay = choices?.listeningShareEnabled && !sharing.paused ? CLEAR_GRACE_MS : 0;
      clearTimer = setTimeout(() => {
        clearTimer = null;
        if (!choose()) send(null);
      }, delay);
      return;
    }

    if (clearTimer) clearTimeout(clearTimer);
    clearTimer = null;
    const now = Date.now();
    const stale = now - lastSentAt >= HEARTBEAT_MS;
    const changed =
      !sameTrack(candidate, sharing) ||
      candidate.paused !== sharing?.paused ||
      // The cover often arrives a moment after the title.
      (candidate.artwork ?? null) !== (sharing?.artwork ?? null);
    const actual = positionNow(candidate, now);
    const expected = sharing ? expectedPosition(sharing, now) : null;
    const jumped =
      actual !== null && (expected === null || Math.abs(actual - expected) > RESYNC_THRESHOLD_MS);
    if (!force && !stale && !changed && !jumped) return;
    if (publishTimer) clearTimeout(publishTimer);
    publishTimer = setTimeout(
      () => {
        publishTimer = null;
        const latest = choose();
        if (latest) send(latest);
      },
      force ? 0 : PUBLISH_DEBOUNCE_MS,
    );
  };

  const applyLocal = (local: NowPlayingState) => {
    localAt = Date.now();
    useListeningStore.setState({ local });
    evaluate();
  };

  const stopBridge = bridge?.subscribe(applyLocal);
  void bridge
    ?.get()
    .then(applyLocal)
    .catch(() => undefined);

  let lastChoices = JSON.stringify(currentChoices());
  const stopSettings = useSettingsStore.subscribe((state) => {
    const choices = JSON.stringify(state.machine ? currentChoices() : null);
    if (choices === lastChoices) return;
    lastChoices = choices;
    evaluate(true);
  });

  const heartbeat = setInterval(() => {
    if (useListeningStore.getState().sharing) evaluate();
  }, HEARTBEAT_MS);

  // The server forgets activity when the connection drops: share it again on return.
  const stopSocket = socketManager.bindSocket("listening", (socket, generation) => {
    const onListening = (event: ListeningUpdatedEvent) => {
      if (generation !== socketManager.currentGeneration) return;
      useListeningStore.getState().applyEvent(event);
    };
    socket.on(SOCKET_EVENTS.LISTENING_UPDATED, onListening);
    useListeningStore.getState().reset();
    useListeningStore.setState({ sharing: null });
    // A new connection may reach a server that lost what we sent.
    sentCover = null;
    evaluate(true);
    return () => {
      socket.off(SOCKET_EVENTS.LISTENING_UPDATED, onListening);
    };
  });

  const stopAuth = useAuthStore.subscribe((state, previous) => {
    if (state.status !== previous.status && state.status !== "authenticated") {
      useListeningStore.getState().reset();
      useListeningStore.setState({ sharing: null });
    }
  });

  const prune = setInterval(() => {
    const now = Date.now();
    const { byUser } = useListeningStore.getState();
    const expired = Object.keys(byUser).filter((id) => !isLive(byUser[id], now));
    if (expired.length === 0) return;
    useListeningStore.setState((state) => {
      const next = { ...state.byUser };
      for (const id of expired) delete next[id];
      return { byUser: next };
    });
  }, 30_000);

  return () => {
    publisherStarted = false;
    stopBridge?.();
    stopSettings();
    stopSocket();
    stopAuth();
    clearInterval(heartbeat);
    clearInterval(prune);
    if (publishTimer) clearTimeout(publishTimer);
    if (clearTimer) clearTimeout(clearTimer);
  };
}
