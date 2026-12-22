import {
  LISTENING_LIMITS,
  type ListeningActivityInput,
  type ListeningDTO,
  type ListeningUpdatedEvent,
  SOCKET_EVENTS,
} from "@orrbit/shared";
import { useEffect } from "react";
import { create } from "zustand";
import type { NowPlayingState } from "../../../preload/bridge-types.js";
import { api } from "../lib/api.js";
import { type ListeningChoices, pickListening, sameTrack } from "../lib/listening.js";
import { socketManager } from "../lib/socket.js";
import { useAuthStore } from "./auth.js";
import { useSettingsStore } from "./settings.js";

const LOOKUP_DEBOUNCE_MS = 150;
/** A lookup answer stays good this long; live events keep it current meanwhile. */
const LOOKUP_FRESH_MS = 60_000;
const PUBLISH_DEBOUNCE_MS = 1_500;
/** Short pauses and track changes should not blink the activity off and on. */
const CLEAR_GRACE_MS = 8_000;
const HEARTBEAT_MS = 2 * 60_000;

interface ListeningState {
  /** What other people (and you) are listening to, as the server allows you to see. */
  byUser: Record<string, ListeningDTO>;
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
        for (const id of chunk) {
          if (listening[id]) byUser[id] = listening[id];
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
      if (listening) byUser[userId] = listening;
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

function isLive(listening: ListeningDTO | undefined, now = Date.now()): listening is ListeningDTO {
  return Boolean(listening && Date.parse(listening.expiresAt) > now);
}

/** What `userId` is listening to, fetched on first use and kept live. */
export function useListening(userId: string | null | undefined): ListeningDTO | null {
  const listening = useListeningStore((state) => (userId ? state.byUser[userId] : undefined));
  useEffect(() => {
    if (userId) useListeningStore.getState().request([userId]);
  }, [userId]);
  return isLive(listening) ? listening : null;
}

/* ── Publishing what plays on this computer ─────────────────────────────── */

function currentChoices(): ListeningChoices | null {
  const machine = useSettingsStore.getState().machine;
  if (!machine) return null;
  return {
    listeningShareEnabled: machine.listeningShareEnabled === true,
    listeningIgnoreVideos: machine.listeningIgnoreVideos !== false,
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
  let localAt = Date.now();
  let sending = Promise.resolve();

  const send = (next: ListeningActivityInput | null) => {
    sending = sending.then(async () => {
      if (useAuthStore.getState().status !== "authenticated") return;
      try {
        if (next) {
          // Same track: the server keeps its start time. New track: catch up on the
          // time since Windows last reported the position.
          const positionMs =
            sameTrack(next, useListeningStore.getState().sharing) || next.positionMs === null
              ? null
              : Math.min(next.durationMs ?? Infinity, next.positionMs + (Date.now() - localAt));
          await api.setListening({ ...next, positionMs });
        } else await api.clearListening();
        lastSentAt = Date.now();
        useListeningStore.setState({ sharing: next });
      } catch {
        // The heartbeat or the next change tries again.
      }
    });
  };

  const evaluate = (force = false) => {
    const choices = currentChoices();
    const candidate = choices
      ? pickListening(useListeningStore.getState().local.sessions, choices)
      : null;
    const sharing = useListeningStore.getState().sharing;

    if (!candidate) {
      if (publishTimer) clearTimeout(publishTimer);
      publishTimer = null;
      if (!sharing || clearTimer) return;
      // Switched off: stop at once. Paused or between tracks: wait a moment.
      const delay = choices?.listeningShareEnabled ? CLEAR_GRACE_MS : 0;
      clearTimer = setTimeout(() => {
        clearTimer = null;
        const latest = currentChoices();
        if (!latest || !pickListening(useListeningStore.getState().local.sessions, latest)) {
          send(null);
        }
      }, delay);
      return;
    }

    if (clearTimer) clearTimeout(clearTimer);
    clearTimer = null;
    const stale = Date.now() - lastSentAt >= HEARTBEAT_MS;
    if (!force && !stale && sameTrack(candidate, sharing)) return;
    if (publishTimer) clearTimeout(publishTimer);
    publishTimer = setTimeout(
      () => {
        publishTimer = null;
        const latest = currentChoices();
        const now = latest
          ? pickListening(useListeningStore.getState().local.sessions, latest)
          : null;
        if (now) send(now);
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
