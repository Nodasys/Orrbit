import {
  SOCKET_EVENTS,
  type VoiceCallDTO,
  type VoiceCallMode,
  type VoiceChannelPresenceDTO,
  type VoiceModerationResultDTO,
} from "@orrbit/shared";
import { create } from "zustand";
import type { DisplayMediaSource } from "../../../preload/bridge-types.js";
import { api } from "../lib/api.js";
import { voiceSessionManager, type VoiceSessionSnapshot } from "../lib/voice-session-manager.js";
import { socketManager } from "../lib/socket.js";
import { useChatStore } from "./chat.js";

interface VoiceState {
  session: VoiceSessionSnapshot;
  presenceByChannel: Record<string, VoiceChannelPresenceDTO>;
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
  selectDisplaySource: (id: string, shareAudio: boolean) => Promise<void>;
  cancelDisplaySourcePicker: () => void;
  setParticipantMuted: (userId: string, muted: boolean) => void;
  setParticipantVolume: (userId: string, volume: number) => void;
  clearError: () => void;
}

export const useVoiceStore = create<VoiceState>((set, get) => ({
  session: voiceSessionManager.getSnapshot(),
  presenceByChannel: {},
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
          presenceByChannel: { ...state.presenceByChannel, [presence.channelId]: presence },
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
          .catch((error) =>
            set({ error: error instanceof Error ? error.message : "Voice moderation failed" }),
          );
      };
      socket.on(SOCKET_EVENTS.VOICE_PRESENCE_UPDATED, onPresence);
      socket.on(SOCKET_EVENTS.VOICE_CALL_INCOMING, onIncoming);
      socket.on(SOCKET_EVENTS.VOICE_CALL_UPDATED, onCall);
      socket.on(SOCKET_EVENTS.VOICE_MODERATION_UPDATED, onModeration);
      void get().refreshPresence(
        useChatStore
          .getState()
          .channels.filter((channel) => channel.kind !== "TEXT")
          .map((channel) => channel.id),
      );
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

  async refreshPresence(channelIds) {
    const entries = await Promise.all(
      [...new Set(channelIds)].map(async (channelId) => {
        const presence = await api.getVoiceChannelPresence(channelId).catch(() => null);
        return presence ? ([channelId, presence] as const) : null;
      }),
    );
    set((state) => ({
      presenceByChannel: {
        ...state.presenceByChannel,
        ...Object.fromEntries(entries.filter((entry) => entry !== null)),
      },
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
    await voiceSessionManager.disconnect();
    set({ activeCall: null, error: null });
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
      await voiceSessionManager
        .setScreenShare(false)
        .catch((error) => set({ error: message(error) }));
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
    set({ displaySourceSelecting: true, error: null });
    try {
      await window.orrbit.media.selectDisplaySource(id, shareAudio);
      await voiceSessionManager.setScreenShare(true, shareAudio);
      set({
        displaySourcePickerOpen: false,
        displaySourceSelecting: false,
        displaySources: [],
      });
    } catch (error) {
      set({ displaySourceSelecting: false, error: message(error) });
    }
  },
  cancelDisplaySourcePicker: () =>
    set({
      displaySourcePickerOpen: false,
      displaySourcePickerLoading: false,
      displaySourceSelecting: false,
      displaySources: [],
    }),
  setParticipantMuted: (userId, muted) => voiceSessionManager.setParticipantMuted(userId, muted),
  setParticipantVolume: (userId, volume) =>
    voiceSessionManager.setParticipantVolume(userId, volume),
  clearError: () => set({ error: null }),
}));

function message(error: unknown): string {
  return error instanceof Error ? error.message : "Voice and video are unavailable";
}
