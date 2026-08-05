import type { VoiceJoinDTO } from "@orrbit/shared";
import {
  type AudioCaptureOptions,
  ConnectionQuality,
  type LocalAudioTrack,
  type LocalParticipant,
  type Participant,
  type RemoteAudioTrack,
  Room,
  RoomEvent,
  ScreenSharePresets,
  Track,
  VideoPresets,
} from "livekit-client";
import type { MachineSettings } from "../../../preload/bridge-types.js";
import { api } from "./api.js";
import { socketManager } from "./socket.js";
import { VoiceAudioProcessor } from "./voice-audio-processor.js";

export type VoiceConnectionState =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "degraded"
  | "failed";

export interface AttachableMediaTrack {
  attach(element: HTMLMediaElement): HTMLMediaElement;
  detach(element?: HTMLMediaElement): HTMLMediaElement[];
}

export interface VoiceParticipantView {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  local: boolean;
  speaking: boolean;
  quality: "unknown" | "poor" | "good" | "excellent";
  microphoneEnabled: boolean;
  cameraEnabled: boolean;
  screenShareEnabled: boolean;
  mutedByMe: boolean;
  volume: number;
  audioTrack: AttachableMediaTrack | null;
  cameraTrack: AttachableMediaTrack | null;
  screenTrack: AttachableMediaTrack | null;
  screenAudioTrack: AttachableMediaTrack | null;
}

export interface VoiceSessionSnapshot {
  state: VoiceConnectionState;
  scope: "workspace" | "dm" | null;
  channelId: string | null;
  callId: string | null;
  title: string | null;
  selfMuted: boolean;
  selfDeafened: boolean;
  cameraEnabled: boolean;
  screenShareEnabled: boolean;
  serverMuted: boolean;
  serverDeafened: boolean;
  canModerate: boolean;
  participants: VoiceParticipantView[];
  error: string | null;
}

interface VoiceMediaSummary {
  latencyMs: number | null;
  packetLossPercent: number | null;
  resolution: string | null;
  framesPerSecond: number | null;
}

type Listener = (snapshot: VoiceSessionSnapshot) => void;

const initialSnapshot: VoiceSessionSnapshot = {
  state: "disconnected",
  scope: null,
  channelId: null,
  callId: null,
  title: null,
  selfMuted: true,
  selfDeafened: false,
  cameraEnabled: false,
  screenShareEnabled: false,
  serverMuted: false,
  serverDeafened: false,
  canModerate: false,
  participants: [],
  error: null,
};

class VoiceSessionManager {
  private room: Room | null = null;
  private snapshot: VoiceSessionSnapshot = initialSnapshot;
  private listeners = new Set<Listener>();
  private settings: MachineSettings | null = null;
  private previousMuteBeforeDeafen = true;
  private localVolumes = new Map<string, number>();
  private locallyMuted = new Set<string>();
  private stateTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private releaseTimer: number | null = null;
  private pttCleanup: (() => void) | null = null;
  private audioProcessor: VoiceAudioProcessor | null = null;
  private connectGeneration = 0;
  private reconnectHistory: string[] = [];
  private mediaSummary: VoiceMediaSummary = emptyMediaSummary();
  private mediaStatsCollectedAt: string | null = null;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): VoiceSessionSnapshot {
    return this.snapshot;
  }

  getDiagnostics(): Record<string, unknown> {
    const room = this.room;
    const tracks = room
      ? room.localParticipant.getTrackPublications().map((publication) => {
          const settings = publication.track?.mediaStreamTrack.getSettings();
          return {
            source: publication.source,
            kind: publication.kind,
            state: publication.isMuted ? "muted" : "published",
            codec: publication.mimeType ?? null,
            resolution:
              settings?.width && settings.height ? `${settings.width}x${settings.height}` : null,
            framesPerSecond: settings?.frameRate ?? null,
            bitrate: publication.track?.currentBitrate ?? null,
          };
        })
      : [];
    return {
      state: this.snapshot.state,
      scope: this.snapshot.scope,
      transport: "managed_by_livekit",
      latencyMs: this.mediaSummary.latencyMs,
      packetLossPercent: this.mediaSummary.packetLossPercent,
      connectionQuality: room ? qualityName(room.localParticipant.connectionQuality) : "unknown",
      participantCount: this.snapshot.participants.length,
      devices: {
        microphone: this.settings?.inputDeviceId ? "selected" : "default",
        speaker: this.settings?.outputDeviceId ? "selected" : "default",
        camera: this.settings?.videoDeviceId ? "selected" : "default",
      },
      tracks,
      resolution: this.mediaSummary.resolution,
      framesPerSecond: this.mediaSummary.framesPerSecond,
      reconnectCount: this.reconnectHistory.length,
      reconnectHistory: this.reconnectHistory,
      collectedAt: this.mediaStatsCollectedAt,
    };
  }

  async connect(join: VoiceJoinDTO, title: string): Promise<void> {
    await this.disconnect(false);
    const generation = ++this.connectGeneration;
    this.reconnectHistory = [];
    this.mediaSummary = emptyMediaSummary();
    this.mediaStatsCollectedAt = null;
    this.settings = await window.orrbit.settings.get();
    this.patch({
      ...initialSnapshot,
      state: "connecting",
      scope: join.scope,
      channelId: join.channelId,
      callId: join.callId,
      title,
      serverMuted: join.moderation.serverMuted,
      serverDeafened: join.moderation.serverDeafened,
      canModerate: join.permissions.moderateMembers,
    });
    this.audioProcessor = new VoiceAudioProcessor(audioPolicy(this.settings));
    const room = new Room({
      adaptiveStream: { pauseVideoInBackground: true },
      dynacast: true,
      disconnectOnPageLeave: true,
      audioCaptureDefaults: {
        deviceId: this.settings.inputDeviceId ?? undefined,
        echoCancellation: this.settings.echoCancellation,
        noiseSuppression: this.settings.noiseSuppression,
        autoGainControl: this.settings.autoGainControl,
      },
      videoCaptureDefaults: {
        deviceId: this.settings.videoDeviceId ?? undefined,
        resolution: videoResolution(this.settings.videoQuality),
      },
      publishDefaults: { simulcast: true, videoCodec: "vp8", dtx: true },
      audioOutput: { deviceId: this.settings.outputDeviceId ?? undefined },
    });
    this.room = room;
    this.bindRoom(room);
    try {
      await room.connect(join.serverUrl, join.token, { autoSubscribe: true, maxRetries: 3 });
      if (generation !== this.connectGeneration || this.room !== room) {
        await room.disconnect(true);
        return;
      }
      if (this.settings.outputDeviceId) {
        await room
          .switchActiveDevice("audiooutput", this.settings.outputDeviceId)
          .catch(() => false);
      }
      this.patch({ state: "connected", error: null });
      this.installPushToTalk();
      this.heartbeatTimer = window.setInterval(() => {
        this.sendVoiceState();
        void this.collectMediaDiagnostics();
      }, 30_000);
      await window.orrbit.updates?.setContext({ inCall: true });
      this.refreshParticipants();
      void this.collectMediaDiagnostics();
    } catch (error) {
      await room.disconnect(true).catch(() => undefined);
      if (this.room === room) this.room = null;
      this.patch({
        state: "failed",
        error: mediaErrorMessage(error),
        participants: [],
      });
      throw error;
    }
  }

  async disconnect(notifyApi = true): Promise<void> {
    this.connectGeneration += 1;
    const room = this.room;
    const callId = this.snapshot.callId;
    this.room = null;
    this.clearTimers();
    this.pttCleanup?.();
    this.pttCleanup = null;
    await this.audioProcessor?.destroy().catch(() => undefined);
    this.audioProcessor = null;
    if (room) await room.disconnect(true).catch(() => undefined);
    if (notifyApi && callId) await api.leaveVoiceCall(callId).catch(() => undefined);
    await window.orrbit.updates?.setContext({ inCall: false });
    this.snapshot = { ...initialSnapshot };
    this.emit();
  }

  async setMuted(muted: boolean): Promise<void> {
    if (!this.room) return;
    if (!muted && this.snapshot.serverMuted) throw new Error("A moderator muted your microphone");
    const participant = this.room.localParticipant;
    if (muted || participant.getTrackPublication(Track.Source.Microphone)) {
      await participant.setMicrophoneEnabled(!muted, this.audioCaptureOptions());
    } else {
      if (!this.audioProcessor) throw new Error("The microphone processor is unavailable");
      await publishProcessedMicrophone(
        participant,
        this.audioCaptureOptions(),
        this.audioProcessor,
      );
    }
    this.patch({ selfMuted: muted });
    this.refreshParticipants();
  }

  async setDeafened(deafened: boolean): Promise<void> {
    if (!this.room) return;
    if (deafened) {
      this.previousMuteBeforeDeafen = this.snapshot.selfMuted;
      await this.setMuted(true);
    }
    this.patch({ selfDeafened: deafened });
    this.applyRemoteAudioPreferences();
    if (!deafened && !this.previousMuteBeforeDeafen && !this.snapshot.serverMuted) {
      await this.setMuted(false);
    }
    this.scheduleVoiceState();
  }

  async setCamera(enabled: boolean): Promise<void> {
    if (!this.room) return;
    await this.room.localParticipant.setCameraEnabled(enabled, {
      deviceId: this.settings?.videoDeviceId ?? undefined,
      resolution: videoResolution(this.settings?.videoQuality ?? "auto"),
    });
    this.patch({ cameraEnabled: enabled });
    this.refreshParticipants();
  }

  async setScreenShare(enabled: boolean, shareAudio = false): Promise<void> {
    if (!this.room) return;
    const preset = screenResolution(this.settings?.screenShareQuality ?? "text");
    await this.room.localParticipant.setScreenShareEnabled(
      enabled,
      enabled
        ? {
            audio: shareAudio,
            contentHint: this.settings?.screenShareQuality === "smooth" ? "motion" : "text",
            resolution: preset.resolution,
          }
        : undefined,
      { screenShareEncoding: preset.encoding },
    );
    this.patch({ screenShareEnabled: enabled });
    this.refreshParticipants();
  }

  async switchDevice(kind: MediaDeviceKind, deviceId: string): Promise<void> {
    if (!this.room) return;
    await this.room.switchActiveDevice(kind, deviceId, true);
  }

  async applySettings(settings: MachineSettings): Promise<void> {
    const previous = this.settings;
    this.settings = settings;
    this.audioProcessor?.updatePolicy(audioPolicy(settings));
    if (!this.room) return;
    if (previous?.inputDeviceId !== settings.inputDeviceId) {
      await this.room.switchActiveDevice("audioinput", settings.inputDeviceId ?? "default", true);
    }
    if (previous?.outputDeviceId !== settings.outputDeviceId) {
      await this.room.switchActiveDevice("audiooutput", settings.outputDeviceId ?? "default", true);
    }
    if (previous?.videoDeviceId !== settings.videoDeviceId && this.snapshot.cameraEnabled) {
      await this.room.switchActiveDevice("videoinput", settings.videoDeviceId ?? "default", true);
    }
    this.applyRemoteAudioPreferences();
    this.installPushToTalk();
  }

  async applyModeration(input: {
    action: string;
    destinationChannelId?: string | null;
    destinationTitle?: string | null;
    state: {
      serverMuted: boolean;
      serverDeafened: boolean;
      videoAllowed: boolean;
      screenShareAllowed: boolean;
    };
  }): Promise<void> {
    if (input.action === "disconnect") {
      await this.disconnect(false);
      return;
    }
    this.patch({
      serverMuted: input.state.serverMuted,
      serverDeafened: input.state.serverDeafened,
      ...(input.action === "move" && input.destinationChannelId
        ? {
            channelId: input.destinationChannelId,
            title: input.destinationTitle || "Voice channel",
          }
        : {}),
    });
    if (input.state.serverMuted) await this.setMuted(true);
    if (!input.state.videoAllowed && this.snapshot.cameraEnabled) await this.setCamera(false);
    if (!input.state.screenShareAllowed && this.snapshot.screenShareEnabled) {
      await this.setScreenShare(false);
    }
    this.applyRemoteAudioPreferences();
  }

  setParticipantMuted(userId: string, muted: boolean): void {
    if (muted) this.locallyMuted.add(userId);
    else this.locallyMuted.delete(userId);
    this.persistPlayback(userId, muted, this.localVolumes.get(userId) ?? 1);
    this.applyRemoteAudioPreferences();
    this.refreshParticipants();
  }

  setParticipantVolume(userId: string, volume: number): void {
    const normalized = Math.max(0, Math.min(1, volume));
    this.localVolumes.set(userId, normalized);
    this.persistPlayback(userId, this.locallyMuted.has(userId), normalized);
    this.applyRemoteAudioPreferences();
    this.refreshParticipants();
  }

  private bindRoom(room: Room): void {
    const refresh = () => this.refreshParticipants();
    for (const event of [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.TrackPublished,
      RoomEvent.TrackUnpublished,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.ActiveSpeakersChanged,
      RoomEvent.ConnectionQualityChanged,
      RoomEvent.MediaDevicesChanged,
    ]) {
      room.on(event, refresh);
    }
    room.on(RoomEvent.Reconnecting, () => {
      this.reconnectHistory = [...this.reconnectHistory.slice(-9), new Date().toISOString()];
      this.patch({ state: "reconnecting" });
    });
    room.on(RoomEvent.Reconnected, () => {
      this.patch({ state: "connected", error: null });
      this.refreshParticipants();
    });
    room.on(RoomEvent.Disconnected, () => {
      if (this.room !== room) return;
      this.room = null;
      this.clearTimers();
      this.pttCleanup?.();
      this.pttCleanup = null;
      this.patch({ state: "disconnected", participants: [] });
      void window.orrbit.updates?.setContext({ inCall: false });
    });
  }

  private refreshParticipants(): void {
    const room = this.room;
    if (!room) return;
    const participants = [room.localParticipant, ...room.remoteParticipants.values()].map((item) =>
      this.participantView(item),
    );
    this.snapshot = {
      ...this.snapshot,
      cameraEnabled: room.localParticipant.isCameraEnabled,
      screenShareEnabled: room.localParticipant.isScreenShareEnabled,
      participants,
    };
    this.applyRemoteAudioPreferences();
    this.emit();
    this.scheduleVoiceState();
  }

  private participantView(participant: Participant): VoiceParticipantView {
    this.loadPlayback(participant.identity);
    const audio = participant.getTrackPublication(Track.Source.Microphone)?.track;
    const camera = participant.getTrackPublication(Track.Source.Camera)?.track;
    const screen = participant.getTrackPublication(Track.Source.ScreenShare)?.track;
    const screenAudio = participant.getTrackPublication(Track.Source.ScreenShareAudio)?.track;
    return {
      userId: participant.identity,
      displayName: participant.name || participant.identity,
      avatarUrl: avatarFromMetadata(participant.metadata),
      local: participant.isLocal,
      speaking: participant.isSpeaking,
      quality: qualityName(participant.connectionQuality),
      microphoneEnabled: participant.isMicrophoneEnabled,
      cameraEnabled: participant.isCameraEnabled,
      screenShareEnabled: participant.isScreenShareEnabled,
      mutedByMe: this.locallyMuted.has(participant.identity),
      volume: this.localVolumes.get(participant.identity) ?? 1,
      audioTrack: (audio as AttachableMediaTrack | undefined) ?? null,
      cameraTrack: (camera as AttachableMediaTrack | undefined) ?? null,
      screenTrack: (screen as AttachableMediaTrack | undefined) ?? null,
      screenAudioTrack: (screenAudio as AttachableMediaTrack | undefined) ?? null,
    };
  }

  private applyRemoteAudioPreferences(): void {
    if (!this.room) return;
    for (const participant of this.room.remoteParticipants.values()) {
      const muted = shouldSuppressRemoteAudio(
        this.snapshot.selfDeafened,
        this.snapshot.serverDeafened,
        this.locallyMuted.has(participant.identity),
      );
      const volume =
        (this.localVolumes.get(participant.identity) ?? 1) * (this.settings?.outputVolume ?? 1);
      for (const source of [Track.Source.Microphone, Track.Source.ScreenShareAudio]) {
        const track = participant.getTrackPublication(source)?.track as
          | RemoteAudioTrack
          | undefined;
        track?.setVolume(muted ? 0 : Math.max(0, Math.min(1, volume)));
      }
    }
  }

  private scheduleVoiceState(): void {
    if (this.stateTimer !== null) return;
    this.stateTimer = window.setTimeout(() => {
      this.stateTimer = null;
      this.sendVoiceState();
    }, 500);
  }

  private sendVoiceState(): void {
    const local = this.snapshot.participants.find((participant) => participant.local);
    if (!local) return;
    socketManager.instance?.emit("voice:state:update", {
      channelId: this.snapshot.channelId,
      callId: this.snapshot.callId,
      microphonePublished: local.microphoneEnabled,
      selfDeafened: this.snapshot.selfDeafened,
      cameraPublished: local.cameraEnabled,
      screenSharePublished: local.screenShareEnabled,
      screenShareAudioPublished: local.screenShareEnabled,
      speaking: local.speaking,
      connectionQuality: local.quality,
    });
  }

  private async collectMediaDiagnostics(): Promise<void> {
    const room = this.room;
    if (!room) return;
    const stats = await Promise.all(
      room.localParticipant.getTrackPublications().map(async (publication) => {
        const track = publication.track as
          | ({
              getSenderStats?: () => Promise<unknown | unknown[]>;
            } & NonNullable<typeof publication.track>)
          | undefined;
        const result = await track?.getSenderStats?.().catch(() => undefined);
        return result ? (Array.isArray(result) ? result : [result]) : [];
      }),
    );
    if (this.room !== room) return;
    this.mediaSummary = summarizeVoiceSenderStats(stats.flat());
    this.mediaStatsCollectedAt = new Date().toISOString();
  }

  private installPushToTalk(): void {
    this.pttCleanup?.();
    if (!this.settings?.pushToTalk) return;
    if (
      this.settings.pushToTalkAccelerator.trim().toLowerCase() ===
      this.settings.globalShortcutAccelerator.trim().toLowerCase()
    ) {
      this.patch({ error: "Push-to-talk conflicts with the global Orrbit shortcut." });
      return;
    }
    const matches = (event: KeyboardEvent) =>
      keyMatches(this.settings?.pushToTalkAccelerator ?? "Space", event);
    const down = (event: KeyboardEvent) => {
      if (!matches(event) || event.repeat || typingTarget(event.target)) return;
      event.preventDefault();
      if (this.releaseTimer !== null) window.clearTimeout(this.releaseTimer);
      void this.setMuted(false).catch(() => undefined);
    };
    const up = (event: KeyboardEvent) => {
      if (!matches(event)) return;
      event.preventDefault();
      this.releaseTimer = window.setTimeout(
        () => void this.setMuted(true),
        this.settings?.pushToTalkReleaseDelayMs ?? 120,
      );
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    this.pttCleanup = () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
    };
  }

  private audioCaptureOptions() {
    return {
      deviceId: this.settings?.inputDeviceId ?? undefined,
      echoCancellation: this.settings?.echoCancellation ?? true,
      noiseSuppression: this.settings?.noiseSuppression ?? true,
      autoGainControl: this.settings?.autoGainControl ?? true,
    };
  }

  private persistPlayback(userId: string, muted: boolean, volume: number): void {
    localStorage.setItem(`orrbit:voice-playback:${userId}`, JSON.stringify({ muted, volume }));
  }

  private loadPlayback(userId: string): void {
    if (this.localVolumes.has(userId) || this.locallyMuted.has(userId)) return;
    try {
      const value = JSON.parse(
        localStorage.getItem(`orrbit:voice-playback:${userId}`) ?? "null",
      ) as {
        muted?: boolean;
        volume?: number;
      } | null;
      if (value?.muted) this.locallyMuted.add(userId);
      if (typeof value?.volume === "number") this.localVolumes.set(userId, value.volume);
    } catch {
      localStorage.removeItem(`orrbit:voice-playback:${userId}`);
    }
  }

  private clearTimers(): void {
    if (this.stateTimer !== null) window.clearTimeout(this.stateTimer);
    if (this.heartbeatTimer !== null) window.clearInterval(this.heartbeatTimer);
    if (this.releaseTimer !== null) window.clearTimeout(this.releaseTimer);
    this.stateTimer = null;
    this.heartbeatTimer = null;
    this.releaseTimer = null;
  }

  private patch(patch: Partial<VoiceSessionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.snapshot);
  }
}

function videoResolution(quality: MachineSettings["videoQuality"]) {
  if (quality === "1080p") return VideoPresets.h1080.resolution;
  if (quality === "720p") return VideoPresets.h720.resolution;
  if (quality === "data-saver") return VideoPresets.h360.resolution;
  return VideoPresets.h540.resolution;
}

export function summarizeVoiceSenderStats(stats: unknown[]): VoiceMediaSummary {
  let sent = 0;
  let lost = 0;
  const latency: number[] = [];
  let resolution: string | null = null;
  let framesPerSecond: number | null = null;
  for (const entry of stats) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.packetsSent === "number") sent += item.packetsSent;
    if (typeof item.packetsLost === "number") lost += Math.max(0, item.packetsLost);
    if (typeof item.roundTripTime === "number") latency.push(item.roundTripTime * 1_000);
    if (typeof item.frameWidth === "number" && typeof item.frameHeight === "number") {
      resolution = `${item.frameWidth}x${item.frameHeight}`;
    }
    if (typeof item.framesPerSecond === "number") framesPerSecond = item.framesPerSecond;
  }
  return {
    latencyMs:
      latency.length > 0
        ? Math.round(latency.reduce((sum, value) => sum + value, 0) / latency.length)
        : null,
    packetLossPercent: sent + lost > 0 ? Math.round((lost / (sent + lost)) * 10_000) / 100 : null,
    resolution,
    framesPerSecond,
  };
}

export function shouldSuppressRemoteAudio(
  selfDeafened: boolean,
  serverDeafened: boolean,
  participantMutedLocally: boolean,
): boolean {
  return selfDeafened || serverDeafened || participantMutedLocally;
}

export async function publishProcessedMicrophone(
  participant: LocalParticipant,
  options: AudioCaptureOptions,
  processor: VoiceAudioProcessor,
): Promise<void> {
  const [track] = await participant.createTracks({ audio: options, video: false });
  if (!track || track.kind !== Track.Kind.Audio) {
    track?.stop();
    throw new Error("The selected microphone did not provide an audio track");
  }
  try {
    await (track as LocalAudioTrack).setProcessor(processor);
    await participant.publishTrack(track);
  } catch (error) {
    track.stop();
    throw error;
  }
}

function emptyMediaSummary(): VoiceMediaSummary {
  return { latencyMs: null, packetLossPercent: null, resolution: null, framesPerSecond: null };
}

function screenResolution(quality: MachineSettings["screenShareQuality"]) {
  if (quality === "smooth") return ScreenSharePresets.h720fps30;
  if (quality === "balanced") return ScreenSharePresets.h720fps15;
  if (quality === "high") return ScreenSharePresets.h1080fps30;
  return ScreenSharePresets.h1080fps15;
}

function qualityName(quality: ConnectionQuality): VoiceParticipantView["quality"] {
  if (quality === ConnectionQuality.Excellent) return "excellent";
  if (quality === ConnectionQuality.Good) return "good";
  if (quality === ConnectionQuality.Poor) return "poor";
  return "unknown";
}

function avatarFromMetadata(metadata: string | undefined): string | null {
  try {
    const avatarUrl = JSON.parse(metadata ?? "{}")?.avatarUrl;
    return typeof avatarUrl === "string" && avatarUrl ? avatarUrl : null;
  } catch {
    return null;
  }
}

function typingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    Boolean(target.closest("input, textarea, [contenteditable=true]"))
  );
}

function keyMatches(accelerator: string, event: KeyboardEvent): boolean {
  const parts = accelerator
    .toLowerCase()
    .split("+")
    .map((part) => part.trim());
  const key = parts.at(-1) === "space" ? " " : parts.at(-1);
  return (
    event.key.toLowerCase() === key &&
    event.ctrlKey === parts.includes("ctrl") &&
    event.altKey === parts.includes("alt") &&
    event.shiftKey === parts.includes("shift")
  );
}

function mediaErrorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "Microphone, camera, or screen access was denied.";
  }
  if (error instanceof DOMException && error.name === "NotFoundError") {
    return "The selected media device is unavailable.";
  }
  return error instanceof Error ? error.message : "The media connection failed.";
}

function audioPolicy(settings: MachineSettings) {
  return {
    inputVolume: settings.inputVolume,
    voiceActivityDetection: settings.voiceActivityDetection,
    automaticSensitivity: settings.automaticSensitivity,
    voiceActivitySensitivity: settings.voiceActivitySensitivity,
    pushToTalk: settings.pushToTalk,
  };
}

export const voiceSessionManager = new VoiceSessionManager();
