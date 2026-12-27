import {
  SOCKET_EVENTS,
  type VoiceCallDTO,
  type VoiceCallMode,
  type VoiceChannelPresenceDTO,
  type VoiceModerationResultDTO,
} from "@orrbit/shared";
import { create } from "zustand";
import type { DisplayMediaSource } from "../../../preload/bridge-types.js";
import { ApiError, api } from "../lib/api.js";
import { isWebClient } from "../lib/config.js";
import { socketManager } from "../lib/socket.js";
import { getUserFacingErrorMessage } from "../lib/user-facing-error.js";
import { mergeVoicePresenceMap, normalizeVoicePresence } from "../lib/voice-presence.js";
import { type VoiceSessionSnapshot, voiceSessionManager } from "../lib/voice-session-manager.js";
import { useChatStore } from "./chat.js";

/** Older APIs lack GET /workspaces/:id/voice-presence — stop hammering after first 404. */
let workspacePresenceUnsupported = false;

function voiceChannelIds(): string[] {
  return useChatStore
    .getState()
    .channels.filter((channel) => channel.kind === "VOICE" || channel.kind === "STAGE")
    .map((channel) => channel.id);
}

interface VoiceState {
  session: VoiceSessionSnapshot;
  presenceByChannel: Record<string, VoiceChannelPresenceDTO>;
  presenceStale: boolean;
  incomingCall: VoiceCallDTO | null;
  activeCall: VoiceCallDTO | null;
  initialized: boolean;
  error: string | null;
  displaySources: DisplayMediaSource[];
  displaySourcePickerOpen: boolean;
  displaySourcePickerLoading: boolean;
  displaySourceSelecting: boolean;
  initialize: () => () => void;
  joinChannel: (channelId: string, title: string) => Promise<boolean>;
  startCall: (conversationId: string, mode: VoiceCallMode, title: string) => Promise<boolean>;
  acceptCall: (call: VoiceCallDTO, title: string) => Promise<boolean>;
  declineCall: (callId: string) => Promise<void>;
  joinCall: (call: VoiceCallDTO, title: string) => Promise<boolean>;
  loadConversationCall: (conversationId: string) => Promise<void>;
  refreshPresence: (channelIds: string[]) => Promise<void>;
  refreshWorkspacePresence: (workspaceId: string) => Promise<void>;
  clearPresence: () => void;
  prunePresenceToChannels: (channelIds: string[]) => void;
  moderateParticipant: (
    action: import("@orrbit/shared").VoiceModerationAction,
    targetUserId: string,
    destinationChannelId?: string,
  ) => Promise<void>;
  leave: () => Promise<void>;
  setMuted: (muted: boolean) => Promise<void>;
  setDeafened: (deafened: boolean) => Promise<void>;
  setCamera: (enabled: boolean) => Promise<void>;
  setScreenShare: (enabled: boolean) => Promise<void>;
  openScreenSharePicker: () => Promise<void>;
  selectDisplaySource: (id: string, shareAudio: boolean) => Promise<void>;
  cancelDisplaySourcePicker: () => void;
  watchScreenShare: (userId: string) => Promise<void>;
  stopWatchingScreenShare: (userId?: string) => Promise<void>;
  setScreenStreamMuted: (userId: string, muted: boolean) => void;
  setScreenStreamVolume: (userId: string, volume: number) => void;
  setScreenViewerQuality: (
    userId: string,
    quality: import("../lib/screen-share.js").ScreenShareViewerQuality,
  ) => void;
  setParticipantMuted: (userId: string, muted: boolean) => void;
  setParticipantVolume: (userId: string, volume: number) => void;
  clearError: () => void;
}

export const useVoiceStore = create<VoiceState>((set, get) => ({
  session: voiceSessionManager.getSnapshot(),
  presenceByChannel: {},
  presenceStale: false,
  incomingCall: null,
  activeCall: null,
  initialized: false,
  error: null,
  displaySources: [],
  displaySourcePickerOpen: false,
  displaySourcePickerLoading: false,
  displaySourceSelecting: false,

  initialize() {
    if (get().initialized) return () => undefined;
    set({ initialized: true });
    const detachManager = voiceSessionManager.subscribe((session) => set({ session }));
    const detachSocket = socketManager.bindSocket("voice", (socket, generation) => {
      const active = () => generation === socketManager.currentGeneration;
      const onPresence = (presence: VoiceChannelPresenceDTO) => {
        if (!active()) return;
        set((state) => ({
          presenceByChannel: mergeVoicePresenceMap(state.presenceByChannel, presence),
          presenceStale: false,
        }));
      };
      const onIncoming = (call: VoiceCallDTO) => {
        if (active() && get().session.state === "disconnected") set({ incomingCall: call });
      };
      const onCall = (call: VoiceCallDTO) => {
        if (!active()) return;
        set((state) => ({
          activeCall: state.activeCall?.id === call.id ? call : state.activeCall,
          incomingCall:
            state.incomingCall?.id === call.id && call.status === "ENDED"
              ? null
              : state.incomingCall,
        }));
      };
      const onModeration = (result: VoiceModerationResultDTO) => {
        if (!active()) return;
        const destinationTitle = result.destinationChannelId
          ? (useChatStore
              .getState()
              .channels.find((channel) => channel.id === result.destinationChannelId)?.name ?? null)
          : null;
        void voiceSessionManager
          .applyModeration({ ...result, destinationTitle })
          .catch((error) => set({ error: getUserFacingErrorMessage(error, "voice") }));
      };
      socket.on(SOCKET_EVENTS.VOICE_PRESENCE_UPDATED, onPresence);
      socket.on(SOCKET_EVENTS.VOICE_CALL_INCOMING, onIncoming);
      socket.on(SOCKET_EVENTS.VOICE_CALL_UPDATED, onCall);
      socket.on(SOCKET_EVENTS.VOICE_MODERATION_UPDATED, onModeration);
      set({ presenceStale: true });
      const workspaceId = useChatStore.getState().activeWorkspaceId;
      if (workspaceId) {
        void get().refreshWorkspacePresence(workspaceId);
      } else {
        void get().refreshPresence(
          useChatStore
            .getState()
            .channels.filter((channel) => channel.kind !== "TEXT")
            .map((channel) => channel.id),
        );
      }
      return () => {
        socket.off(SOCKET_EVENTS.VOICE_PRESENCE_UPDATED, onPresence);
        socket.off(SOCKET_EVENTS.VOICE_CALL_INCOMING, onIncoming);
        socket.off(SOCKET_EVENTS.VOICE_CALL_UPDATED, onCall);
        socket.off(SOCKET_EVENTS.VOICE_MODERATION_UPDATED, onModeration);
      };
    });
    return () => {
      detachSocket();
      detachManager();
      set({ initialized: false });
    };
  },

  async joinChannel(channelId, title) {
    try {
      const join = await api.joinVoiceChannel(channelId);
      await voiceSessionManager.connect(join, title);
      set({ error: null, incomingCall: null, activeCall: null });
      return true;
    } catch (error) {
      set({ error: message(error) });
      return false;
    }
  },

  async startCall(conversationId, mode, title) {
    try {
      const call = await api.startVoiceCall(conversationId, mode);
      const join = await api.joinVoiceCall(call.id);
      await voiceSessionManager.connect(join, title);
      set({ activeCall: call, incomingCall: null, error: null });
      return true;
    } catch (error) {
      set({ error: message(error) });
      return false;
    }
  },

  async acceptCall(call, title) {
    try {
      const accepted = await api.acceptVoiceCall(call.id);
      const join = await api.joinVoiceCall(call.id);
      await voiceSessionManager.connect(join, title);
      set({ activeCall: accepted, incomingCall: null, error: null });
      return true;
    } catch (error) {
      set({ error: message(error) });
      return false;
    }
  },

  async declineCall(callId) {
    await api.declineVoiceCall(callId).catch((error) => set({ error: message(error) }));
    set((state) => ({
      incomingCall: state.incomingCall?.id === callId ? null : state.incomingCall,
    }));
  },

  async joinCall(call, title) {
    try {
      const join = await api.joinVoiceCall(call.id);
      await voiceSessionManager.connect(join, title);
      set({ activeCall: call, incomingCall: null, error: null });
      return true;
    } catch (error) {
      set({ error: message(error) });
      return false;
    }
  },

  async loadConversationCall(conversationId) {
    const calls = await api.listVoiceCalls(conversationId).catch(() => []);
    const active = calls.find((call) => call.status !== "ENDED") ?? null;
    if (active) set({ activeCall: active });
  },

  async refreshWorkspacePresence(workspaceId) {
    if (workspacePresenceUnsupported) {
      await get().refreshPresence(voiceChannelIds());
      return;
    }
    try {
      const { channels } = await api.getWorkspaceVoicePresence(workspaceId);
      const knownVoiceIds = new Set(voiceChannelIds());
      set((state) => {
        const next = { ...state.presenceByChannel };
        for (const channelId of knownVoiceIds) {
          if (!channels.some((entry) => entry.channelId === channelId)) {
            delete next[channelId];
          }
        }
        for (const presence of channels) {
          Object.assign(next, mergeVoicePresenceMap(next, presence));
        }
        return { presenceByChannel: next, presenceStale: false };
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        workspacePresenceUnsupported = true;
        await get().refreshPresence(voiceChannelIds());
        return;
      }
      // Keep last-known roster; channel join remains available.
      set({ presenceStale: true });
    }
  },

  async refreshPresence(channelIds) {
    const unique = [...new Set(channelIds)];
    if (unique.length === 0) return;
    const workspaceId = useChatStore.getState().activeWorkspaceId;
    if (workspaceId && unique.length > 1 && !workspacePresenceUnsupported) {
      await get().refreshWorkspacePresence(workspaceId);
      return;
    }
    const entries = await Promise.all(
      unique.map(async (channelId) => {
        const presence = await api.getVoiceChannelPresence(channelId).catch(() => null);
        return presence ? normalizeVoicePresence(presence) : null;
      }),
    );
    set((state) => {
      let next = state.presenceByChannel;
      for (const presence of entries) {
        if (!presence) continue;
        next = mergeVoicePresenceMap(next, presence);
      }
      return { presenceByChannel: next, presenceStale: false };
    });
  },

  clearPresence() {
    set({ presenceByChannel: {}, presenceStale: false });
  },

  prunePresenceToChannels(channelIds) {
    const allowed = new Set(channelIds);
    set((state) => ({
      presenceByChannel: Object.fromEntries(
        Object.entries(state.presenceByChannel).filter(([channelId]) => allowed.has(channelId)),
      ),
    }));
  },

  async moderateParticipant(action, targetUserId, destinationChannelId) {
    const channelId = get().session.channelId;
    if (!channelId) return;
    await api
      .moderateVoiceChannel(channelId, { action, targetUserId, destinationChannelId })
      .catch((error) => set({ error: message(error) }));
  },

  async leave() {
    await window.orrbit.media.clearDisplaySource().catch(() => undefined);
    await voiceSessionManager.disconnect();
    set({
      activeCall: null,
      error: null,
      displaySourcePickerOpen: false,
      displaySourcePickerLoading: false,
      displaySourceSelecting: false,
      displaySources: [],
    });
  },

  async setMuted(muted) {
    await voiceSessionManager.setMuted(muted).catch((error) => set({ error: message(error) }));
  },
  async setDeafened(deafened) {
    await voiceSessionManager
      .setDeafened(deafened)
      .catch((error) => set({ error: message(error) }));
  },
  async setCamera(enabled) {
    await voiceSessionManager.setCamera(enabled).catch((error) => set({ error: message(error) }));
  },
  async setScreenShare(enabled) {
    if (!enabled) {
      await voiceSessionManager.stopScreenShare().catch((error) => set({ error: message(error) }));
      return;
    }
    await get().openScreenSharePicker();
  },

  async openScreenSharePicker() {
    if (get().displaySourcePickerOpen || get().displaySourceSelecting) return;
    const phase = get().session.screenShare.phase;
    if (phase === "starting" || phase === "stopping") return;
    if (isWebClient) {
      // Browsers show their own screen and window picker when sharing starts.
      set({
        displaySources: [
          { id: "browser", name: "Screen", kind: "screen", thumbnail: "", appIcon: null },
        ],
      });
      await get().selectDisplaySource("browser", true);
      return;
    }
    set({ displaySourcePickerOpen: true, displaySourcePickerLoading: true, error: null });
    try {
      const displaySources = await window.orrbit.media.listDisplaySources();
      if (displaySources.length === 0)
        throw new Error("No screens or windows are available to share");
      set({ displaySources, displaySourcePickerLoading: false });
    } catch (error) {
      set({
        displaySourcePickerOpen: false,
        displaySourcePickerLoading: false,
        error: message(error),
      });
    }
  },

  async selectDisplaySource(id, shareAudio) {
    if (get().displaySourceSelecting) return;
    const source = get().displaySources.find((entry) => entry.id === id);
    if (!source) {
      set({ error: "The selected window is no longer available." });
      return;
    }
    const replacing = get().session.screenShareEnabled;
    set({ displaySourceSelecting: true, error: null });
    try {
      await window.orrbit.media.selectDisplaySource(id, shareAudio);
      const payload = {
        sourceId: source.id,
        sourceKind: source.kind,
        sourceName: source.name,
        shareAudio,
      };
      if (replacing) {
        await voiceSessionManager.switchScreenShare(payload);
      } else {
        await voiceSessionManager.startScreenShare(payload);
      }
      set({
        displaySourcePickerOpen: false,
        displaySourceSelecting: false,
        displaySources: [],
      });
    } catch (error) {
      await window.orrbit.media.clearDisplaySource().catch(() => undefined);
      // Keep the picker closed; an active share survives failed switches.
      set({
        displaySourceSelecting: false,
        displaySourcePickerOpen: false,
        displaySources: [],
        error: message(error),
      });
    }
  },

  cancelDisplaySourcePicker() {
    if (get().displaySourceSelecting) return;
    void window.orrbit.media.clearDisplaySource().catch(() => undefined);
    set({
      displaySourcePickerOpen: false,
      displaySourcePickerLoading: false,
      displaySourceSelecting: false,
      displaySources: [],
    });
  },

  async watchScreenShare(userId) {
    await voiceSessionManager
      .watchScreenShare(userId)
      .catch((error) => set({ error: message(error) }));
  },

  async stopWatchingScreenShare(userId) {
    await voiceSessionManager
      .stopWatchingScreenShare(userId)
      .catch((error) => set({ error: message(error) }));
  },

  setScreenStreamMuted(userId, muted) {
    voiceSessionManager.setScreenStreamMuted(userId, muted);
  },

  setScreenStreamVolume(userId, volume) {
    voiceSessionManager.setScreenStreamVolume(userId, volume);
  },

  setScreenViewerQuality(userId, quality) {
    voiceSessionManager.setScreenViewerQuality(userId, quality);
  },

  setParticipantMuted(userId, muted) {
    voiceSessionManager.setParticipantMuted(userId, muted);
  },
  setParticipantVolume(userId, volume) {
    voiceSessionManager.setParticipantVolume(userId, volume);
  },
  clearError() {
    set({ error: null });
  },
}));

function message(error: unknown): string {
  return getUserFacingErrorMessage(error, "voice");
}

/** True while a call is joined or rejoining, so call shortcuts have something to act on. */
export function isInCall(): boolean {
  const state = useVoiceStore.getState().session.state;
  return state === "connected" || state === "reconnecting" || state === "degraded";
}
