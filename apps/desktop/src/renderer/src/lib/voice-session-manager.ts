import type { VoiceJoinDTO } from "@orrbit/shared";
import {
  type AudioCaptureOptions,
  ConnectionQuality,
  type LocalAudioTrack,
  type LocalParticipant,
  type LocalTrack,
  type Participant,
  type RemoteAudioTrack,
  type RemoteParticipant,
  type RemoteTrackPublication,
  Room,
  RoomEvent,
  ScreenSharePresets,
  Track,
  VideoPresets,
  VideoQuality,
} from "livekit-client";
import type { MachineSettings } from "../../../preload/bridge-types.js";
import { api } from "./api.js";
import {
  categorizeScreenShareError,
  idleScreenSharePublishState,
  type ScreenSharePublishState,
  type ScreenShareSourceKind,
  type ScreenShareViewerQuality,
} from "./screen-share.js";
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
  /** True when this participant is publishing a screen share (availability, not viewing). */
  screenShareAvailable: boolean;
  screenShareAudioAvailable: boolean;
  /** True when the local user is watching this participant's screen (or local preview). */
  screenShareViewing: boolean;
  screenShareSubscribing: boolean;
  /** @deprecated Prefer screenShareAvailable — kept for local publisher control UI. */
  screenShareEnabled: boolean;
  mutedByMe: boolean;
  volume: number;
  screenStreamVolume: number;
  screenStreamMuted: boolean;
  viewerQuality: ScreenShareViewerQuality;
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
  screenShare: ScreenSharePublishState;
  serverMuted: boolean;
  serverDeafened: boolean;
  canModerate: boolean;
  /** Participant identity whose screen is focused/watched locally (one at a time). */
  watchingScreenUserId: string | null;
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
  screenShare: idleScreenSharePublishState(),
  serverMuted: false,
  serverDeafened: false,
  canModerate: false,
  watchingScreenUserId: null,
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
  private screenStreamVolumes = new Map<string, number>();
  private screenStreamMuted = new Set<string>();
  private viewerQuality = new Map<string, ScreenShareViewerQuality>();
  private watchingUserId: string | null = null;
  private preferredWatchUserId: string | null = null;
  private subscribingUserIds = new Set<string>();
  private stateTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private releaseTimer: number | null = null;
  private pttCleanup: (() => void) | null = null;
  private audioProcessor: VoiceAudioProcessor | null = null;
  private connectGeneration = 0;
  private screenGeneration = 0;
  private screenOp: Promise<void> | null = null;
  private screenTrackCleanups: Array<() => void> = [];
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
      screenShare: this.snapshot.screenShare,
      watchingScreenUserId: this.watchingUserId,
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
    this.watchingUserId = null;
    this.preferredWatchUserId = null;
    this.subscribingUserIds.clear();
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
      // Selective subscription: mic/camera auto; screen share opt-in via watchScreenShare.
      await room.connect(join.serverUrl, join.token, { autoSubscribe: false, maxRetries: 3 });
      if (generation !== this.connectGeneration || this.room !== room) {
        await room.disconnect(true);
        return;
      }
      this.subscribeExistingRemoteTracks(room);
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
    this.screenGeneration += 1;
    const room = this.room;
    const callId = this.snapshot.callId;
    this.room = null;
    this.clearScreenTrackListeners();
    this.watchingUserId = null;
    this.preferredWatchUserId = null;
    this.subscribingUserIds.clear();
    this.clearTimers();
    this.pttCleanup?.();
    this.pttCleanup = null;
    await this.audioProcessor?.destroy().catch(() => undefined);
    this.audioProcessor = null;
    await window.orrbit.media.clearDisplaySource().catch(() => undefined);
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

  /**
   * Canonical screen-share start. Pending Electron source must already be armed via IPC.
   * Single-flight: concurrent starts share one operation; stop bumps generation to cancel.
   */
  async startScreenShare(input: {
    sourceId: string;
    sourceKind: ScreenShareSourceKind;
    sourceName: string;
    shareAudio: boolean;
  }): Promise<void> {
    if (!this.room) throw new Error("Screen sharing couldn't start.");
    if (this.room.localParticipant.getTrackPublication(Track.Source.ScreenShare)) {
      return this.switchScreenShare(input);
    }
    if (this.screenOp) return this.screenOp;
    const generation = ++this.screenGeneration;
    this.screenOp = this.runStartScreenShare(generation, input).finally(() => {
      if (this.screenGeneration === generation) this.screenOp = null;
    });
    return this.screenOp;
  }

  /**
   * Replace the published screen source without tearing down the voice session.
   * Captures the new stream first; only then unpublishes the old tracks.
   * If capture fails, the existing share keeps running.
   */
  async switchScreenShare(input: {
    sourceId: string;
    sourceKind: ScreenShareSourceKind;
    sourceName: string;
    shareAudio: boolean;
  }): Promise<void> {
    if (!this.room) throw new Error("Screen sharing couldn't start.");
    if (!this.room.localParticipant.getTrackPublication(Track.Source.ScreenShare)) {
      return this.startScreenShare(input);
    }
    if (this.screenOp) return this.screenOp;
    const generation = ++this.screenGeneration;
    this.screenOp = this.runSwitchScreenShare(generation, input).finally(() => {
      if (this.screenGeneration === generation) this.screenOp = null;
    });
    return this.screenOp;
  }

  /** Canonical screen-share stop — local publisher only. */
  async stopScreenShare(): Promise<void> {
    const generation = ++this.screenGeneration;
    const prior = this.screenOp;
    this.screenOp = this.runStopScreenShare(generation, prior).finally(() => {
      if (this.screenGeneration === generation) this.screenOp = null;
    });
    return this.screenOp;
  }

  /** @deprecated Prefer startScreenShare / stopScreenShare. */
  async setScreenShare(enabled: boolean, shareAudio = false): Promise<void> {
    if (!enabled) {
      await this.stopScreenShare();
      return;
    }
    await this.startScreenShare({
      sourceId: this.snapshot.screenShare.sourceId ?? "unknown",
      sourceKind: this.snapshot.screenShare.sourceKind ?? "screen",
      sourceName: this.snapshot.screenShare.sourceName ?? "Screen",
      shareAudio,
    });
  }

  async watchScreenShare(userId: string): Promise<void> {
    if (!this.room) return;
    if (this.watchingUserId && this.watchingUserId !== userId) {
      await this.stopWatchingScreenShare(this.watchingUserId);
    }
    this.preferredWatchUserId = userId;
    this.subscribingUserIds.add(userId);
    this.refreshParticipants();
    try {
      await this.setScreenSubscriptions(userId, true);
      this.watchingUserId = userId;
      this.subscribingUserIds.delete(userId);
      this.patch({ watchingScreenUserId: userId });
      this.refreshParticipants();
    } catch (error) {
      this.subscribingUserIds.delete(userId);
      this.preferredWatchUserId = this.watchingUserId;
      this.refreshParticipants();
      throw new Error("We couldn't load this stream. Try again.");
    }
  }

  async stopWatchingScreenShare(userId?: string): Promise<void> {
    const target = userId ?? this.watchingUserId;
    if (!target) return;
    if (this.preferredWatchUserId === target) this.preferredWatchUserId = null;
    this.subscribingUserIds.delete(target);
    await this.setScreenSubscriptions(target, false);
    if (this.watchingUserId === target) {
      this.watchingUserId = null;
      this.patch({ watchingScreenUserId: null });
    }
    this.refreshParticipants();
  }

  setScreenStreamMuted(userId: string, muted: boolean): void {
    if (muted) this.screenStreamMuted.add(userId);
    else this.screenStreamMuted.delete(userId);
    this.applyRemoteAudioPreferences();
    this.refreshParticipants();
  }

  setScreenStreamVolume(userId: string, volume: number): void {
    this.screenStreamVolumes.set(userId, Math.max(0, Math.min(1, volume)));
    this.applyRemoteAudioPreferences();
    this.refreshParticipants();
  }

  setScreenViewerQuality(userId: string, quality: ScreenShareViewerQuality): void {
    this.viewerQuality.set(userId, quality);
    this.applyViewerQuality(userId);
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
      await this.stopScreenShare();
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

  private async runStartScreenShare(
    generation: number,
    input: {
      sourceId: string;
      sourceKind: ScreenShareSourceKind;
      sourceName: string;
      shareAudio: boolean;
    },
  ): Promise<void> {
    const room = this.room;
    if (!room) throw new Error("Screen sharing couldn't start.");
    this.patchScreenShare({
      phase: "starting",
      sourceId: input.sourceId,
      sourceKind: input.sourceKind,
      sourceName: input.sourceName,
      audioRequested: input.shareAudio,
      audioAvailable: false,
      audioUnavailableNotice: null,
      error: null,
      errorCategory: null,
    });
    try {
      const audioPublished = await this.publishScreenTracks(
        room,
        input.shareAudio,
        input.sourceId,
        generation,
      );
      if (generation !== this.screenGeneration || this.room !== room) {
        await room.localParticipant.setScreenShareEnabled(false).catch(() => undefined);
        return;
      }
      this.patchScreenShare({
        phase: "publishing",
        audioAvailable: audioPublished,
        audioUnavailableNotice:
          input.shareAudio && !audioPublished
            ? "Screen audio isn't available for this source."
            : null,
      });
      this.patch({ screenShareEnabled: true, error: null });
      this.refreshParticipants();
    } catch (error) {
      if (generation !== this.screenGeneration) return;
      await room.localParticipant.setScreenShareEnabled(false).catch(() => undefined);
      await window.orrbit.media.clearDisplaySource().catch(() => undefined);
      const categorized = categorizeScreenShareError(error);
      this.patchScreenShare({
        ...idleScreenSharePublishState(),
        phase: "failed",
        error: categorized.message,
        errorCategory: categorized.category,
      });
      this.patch({ screenShareEnabled: false, error: categorized.message });
      this.refreshParticipants();
      throw new Error(categorized.message);
    }
  }

  private async runSwitchScreenShare(
    generation: number,
    input: {
      sourceId: string;
      sourceKind: ScreenShareSourceKind;
      sourceName: string;
      shareAudio: boolean;
    },
  ): Promise<void> {
    const room = this.room;
    if (!room) throw new Error("Screen sharing couldn't start.");
    const previous = { ...this.snapshot.screenShare };
    this.patchScreenShare({
      phase: "starting",
      error: null,
      errorCategory: null,
    });
    let created: LocalTrack[] | null = null;
    try {
      const captured = await this.createScreenCaptureTracks(
        room,
        input.shareAudio,
        input.sourceId,
        generation,
      );
      created = captured.tracks;
      if (generation !== this.screenGeneration || this.room !== room) {
        for (const track of created) track.stop();
        return;
      }
      // Old share stays live until capture succeeds — then replace publications.
      await this.unpublishLocalScreenTracks(room);
      const audioPublished = await this.publishCreatedScreenTracks(
        room,
        created,
        generation,
        captured.audioOk,
      );
      created = null;
      if (generation !== this.screenGeneration || this.room !== room) {
        await room.localParticipant.setScreenShareEnabled(false).catch(() => undefined);
        return;
      }
      this.patchScreenShare({
        phase: "publishing",
        sourceId: input.sourceId,
        sourceKind: input.sourceKind,
        sourceName: input.sourceName,
        audioRequested: input.shareAudio,
        audioAvailable: audioPublished,
        audioUnavailableNotice:
          input.shareAudio && !audioPublished
            ? "Screen audio isn't available for this source."
            : null,
        error: null,
        errorCategory: null,
      });
      this.patch({ screenShareEnabled: true, error: null });
      this.refreshParticipants();
    } catch (error) {
      if (created) {
        for (const track of created) track.stop();
      }
      await window.orrbit.media.clearDisplaySource().catch(() => undefined);
      if (generation !== this.screenGeneration) return;
      const stillSharing = Boolean(
        room.localParticipant.getTrackPublication(Track.Source.ScreenShare),
      );
      const categorized = categorizeScreenShareError(error);
      if (stillSharing) {
        // Capture failed before replace — keep the live share and surface a friendly error.
        this.patchScreenShare({
          ...previous,
          phase: "publishing",
          error: null,
          errorCategory: null,
        });
        this.patch({ screenShareEnabled: true, error: categorized.message });
        this.refreshParticipants();
        throw new Error(categorized.message);
      }
      this.patchScreenShare({
        ...idleScreenSharePublishState(),
        phase: "failed",
        error: categorized.message,
        errorCategory: categorized.category,
      });
      this.patch({ screenShareEnabled: false, error: categorized.message });
      this.refreshParticipants();
      throw new Error(categorized.message);
    }
  }

  private async publishScreenTracks(
    room: Room,
    shareAudio: boolean,
    sourceId: string,
    generation: number,
  ): Promise<boolean> {
    const captured = await this.createScreenCaptureTracks(
      room,
      shareAudio,
      sourceId,
      generation,
    );
    return this.publishCreatedScreenTracks(room, captured.tracks, generation, captured.audioOk);
  }

  private async createScreenCaptureTracks(
    room: Room,
    shareAudio: boolean,
    sourceId: string,
    generation: number,
  ): Promise<{ tracks: LocalTrack[]; audioOk: boolean }> {
    const preset = screenResolution(this.settings?.screenShareQuality ?? "text");
    const contentHint =
      this.settings?.screenShareQuality === "smooth" ? ("motion" as const) : ("text" as const);

    let tracks: LocalTrack[];
    let audioOk = false;
    try {
      tracks = await room.localParticipant.createScreenTracks({
        audio: shareAudio,
        contentHint,
        resolution: preset.resolution,
      });
      audioOk = tracks.some((track) => track.kind === Track.Kind.Audio);
    } catch (error) {
      if (!shareAudio) throw error;
      // Audio must not cancel video — re-arm pending without loopback and retry video-only.
      await window.orrbit.media.selectDisplaySource(sourceId, false);
      if (generation !== this.screenGeneration) throw new Error("cancelled");
      tracks = await room.localParticipant.createScreenTracks({
        audio: false,
        contentHint,
        resolution: preset.resolution,
      });
      audioOk = false;
    }

    if (generation !== this.screenGeneration) {
      for (const track of tracks) track.stop();
      throw new Error("cancelled");
    }
    return { tracks, audioOk };
  }

  private async publishCreatedScreenTracks(
    room: Room,
    tracks: LocalTrack[],
    generation: number,
    audioOk: boolean,
  ): Promise<boolean> {
    const preset = screenResolution(this.settings?.screenShareQuality ?? "text");
    const publishOptions = {
      screenShareEncoding: preset.encoding,
      simulcast: true,
      videoCodec: "vp8" as const,
    };
    this.clearScreenTrackListeners();
    for (const track of tracks) {
      await room.localParticipant.publishTrack(track, publishOptions);
      const media = track.mediaStreamTrack;
      const onEnded = () => {
        if (this.screenGeneration !== generation) return;
        void this.handleLocalScreenEnded();
      };
      media.addEventListener("ended", onEnded);
      this.screenTrackCleanups.push(() => media.removeEventListener("ended", onEnded));
    }
    return audioOk;
  }

  private async unpublishLocalScreenTracks(room: Room): Promise<void> {
    this.clearScreenTrackListeners();
    const publications = [...room.localParticipant.trackPublications.values()].filter(
      (publication) =>
        publication.source === Track.Source.ScreenShare ||
        publication.source === Track.Source.ScreenShareAudio,
    );
    for (const publication of publications) {
      const track = publication.track;
      if (!track) continue;
      await room.localParticipant.unpublishTrack(track, true);
    }
  }

  private async runStopScreenShare(generation: number, prior: Promise<void> | null): Promise<void> {
    this.patchScreenShare({ phase: "stopping", error: null, errorCategory: null });
    await prior?.catch(() => undefined);
    this.clearScreenTrackListeners();
    await window.orrbit.media.clearDisplaySource().catch(() => undefined);
    const room = this.room;
    if (room) {
      await room.localParticipant.setScreenShareEnabled(false).catch(() => undefined);
    }
    if (generation !== this.screenGeneration) return;
    this.patchScreenShare(idleScreenSharePublishState());
    this.patch({ screenShareEnabled: false });
    this.refreshParticipants();
  }

  private async handleLocalScreenEnded(): Promise<void> {
    const generation = ++this.screenGeneration;
    this.clearScreenTrackListeners();
    await window.orrbit.media.clearDisplaySource().catch(() => undefined);
    if (this.room) {
      await this.room.localParticipant.setScreenShareEnabled(false).catch(() => undefined);
    }
    if (generation !== this.screenGeneration) return;
    this.screenOp = null;
    this.patchScreenShare({
      ...idleScreenSharePublishState(),
      phase: "idle",
      error: "Screen sharing stopped.",
      errorCategory: "cancelled",
    });
    this.patch({ screenShareEnabled: false, error: "Screen sharing stopped." });
    this.refreshParticipants();
  }

  private bindRoom(room: Room): void {
    const refresh = () => this.refreshParticipants();
    for (const event of [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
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

    room.on(RoomEvent.TrackPublished, (publication, participant) => {
      if (!participant.isLocal) {
        this.applySubscriptionPolicy(publication as RemoteTrackPublication, participant.identity);
      }
      this.refreshParticipants();
      if (
        this.preferredWatchUserId === participant.identity &&
        isScreenSource(publication.source) &&
        this.watchingUserId !== participant.identity
      ) {
        void this.watchScreenShare(participant.identity).catch(() => undefined);
      }
    });

    room.on(RoomEvent.TrackUnpublished, (publication, participant) => {
      if (
        publication.source === Track.Source.ScreenShare &&
        this.watchingUserId === participant.identity
      ) {
        this.watchingUserId = null;
        this.preferredWatchUserId = null;
        this.subscribingUserIds.delete(participant.identity);
        this.patch({ watchingScreenUserId: null });
      }
      this.refreshParticipants();
    });

    room.on(RoomEvent.ParticipantConnected, (participant) => {
      for (const publication of participant.trackPublications.values()) {
        this.applySubscriptionPolicy(publication, participant.identity);
      }
      this.refreshParticipants();
    });

    room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      if (this.watchingUserId === participant.identity) {
        this.watchingUserId = null;
        this.preferredWatchUserId = null;
        this.subscribingUserIds.delete(participant.identity);
        this.patch({ watchingScreenUserId: null });
      }
      this.refreshParticipants();
    });

    room.on(RoomEvent.Reconnecting, () => {
      this.reconnectHistory = [...this.reconnectHistory.slice(-9), new Date().toISOString()];
      this.patch({ state: "reconnecting" });
    });
    room.on(RoomEvent.Reconnected, () => {
      this.subscribeExistingRemoteTracks(room);
      if (this.preferredWatchUserId) {
        const stillSharing = [...room.remoteParticipants.values()].some(
          (participant) =>
            participant.identity === this.preferredWatchUserId &&
            Boolean(participant.getTrackPublication(Track.Source.ScreenShare)),
        );
        if (stillSharing) {
          void this.watchScreenShare(this.preferredWatchUserId).catch(() => {
            this.preferredWatchUserId = null;
            this.watchingUserId = null;
            this.patch({ watchingScreenUserId: null });
            this.refreshParticipants();
          });
        } else {
          this.preferredWatchUserId = null;
          this.watchingUserId = null;
          this.patch({ watchingScreenUserId: null });
        }
      }
      // Reconcile local publisher flag with actual publications.
      const stillPublishing = Boolean(
        room.localParticipant.getTrackPublication(Track.Source.ScreenShare),
      );
      if (!stillPublishing && this.snapshot.screenShareEnabled) {
        this.clearScreenTrackListeners();
        this.patchScreenShare(idleScreenSharePublishState());
        this.patch({ screenShareEnabled: false });
      }
      this.patch({ state: "connected", error: null });
      this.refreshParticipants();
    });
    room.on(RoomEvent.Disconnected, () => {
      if (this.room !== room) return;
      this.room = null;
      this.clearScreenTrackListeners();
      this.clearTimers();
      this.pttCleanup?.();
      this.pttCleanup = null;
      this.watchingUserId = null;
      this.preferredWatchUserId = null;
      this.patch({
        state: "disconnected",
        participants: [],
        watchingScreenUserId: null,
        screenShare: idleScreenSharePublishState(),
        screenShareEnabled: false,
      });
      void window.orrbit.updates?.setContext({ inCall: false });
    });
  }

  private subscribeExistingRemoteTracks(room: Room): void {
    for (const participant of room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) {
        this.applySubscriptionPolicy(publication, participant.identity);
      }
    }
  }

  private applySubscriptionPolicy(
    publication: RemoteTrackPublication,
    participantIdentity: string,
  ): void {
    if (isScreenSource(publication.source)) {
      const shouldWatch =
        this.watchingUserId === participantIdentity ||
        this.preferredWatchUserId === participantIdentity;
      publication.setSubscribed(Boolean(shouldWatch));
      return;
    }
    if (!publication.isSubscribed) publication.setSubscribed(true);
  }

  private findRemoteParticipant(userId: string): RemoteParticipant | undefined {
    const room = this.room;
    if (!room) return undefined;
    return [...room.remoteParticipants.values()].find(
      (participant) => participant.identity === userId,
    );
  }

  private async setScreenSubscriptions(userId: string, subscribed: boolean): Promise<void> {
    if (this.room?.localParticipant.identity === userId) return;
    const participant = this.findRemoteParticipant(userId);
    if (!participant) {
      if (!subscribed) return;
      throw new Error("missing_participant");
    }
    const video = participant.getTrackPublication(Track.Source.ScreenShare) as
      | RemoteTrackPublication
      | undefined;
    const audio = participant.getTrackPublication(Track.Source.ScreenShareAudio) as
      | RemoteTrackPublication
      | undefined;
    if (subscribed && !video) throw new Error("missing_screen");
    video?.setSubscribed(subscribed);
    audio?.setSubscribed(subscribed);
    if (subscribed) this.applyViewerQuality(userId);
    if (subscribed) {
      await waitFor(
        () => Boolean(video?.track),
        4_000,
        "We couldn't load this stream. Try again.",
      );
    }
  }

  private applyViewerQuality(userId: string): void {
    const participant = this.findRemoteParticipant(userId);
    const publication = participant?.getTrackPublication(Track.Source.ScreenShare) as
      | RemoteTrackPublication
      | undefined;
    if (!publication) return;
    const quality = this.viewerQuality.get(userId) ?? "auto";
    if (quality === "auto") {
      publication.setVideoQuality(VideoQuality.HIGH);
      return;
    }
    publication.setVideoQuality(
      quality === "high"
        ? VideoQuality.HIGH
        : quality === "medium"
          ? VideoQuality.MEDIUM
          : VideoQuality.LOW,
    );
  }

  private refreshParticipants(): void {
    const room = this.room;
    if (!room) return;
    const localScreen = Boolean(
      room.localParticipant.getTrackPublication(Track.Source.ScreenShare),
    );
    const localScreenAudio = Boolean(
      room.localParticipant.getTrackPublication(Track.Source.ScreenShareAudio),
    );
    const participants = [room.localParticipant, ...room.remoteParticipants.values()].map((item) =>
      this.participantView(item),
    );
    this.snapshot = {
      ...this.snapshot,
      cameraEnabled: room.localParticipant.isCameraEnabled,
      screenShareEnabled: localScreen,
      screenShare: {
        ...this.snapshot.screenShare,
        phase: localScreen
          ? "publishing"
          : this.snapshot.screenShare.phase === "starting" ||
              this.snapshot.screenShare.phase === "stopping"
            ? this.snapshot.screenShare.phase
            : this.snapshot.screenShare.phase === "failed"
              ? "failed"
              : "idle",
        audioAvailable: localScreen ? localScreenAudio : false,
      },
      watchingScreenUserId: this.watchingUserId,
      participants,
    };
    this.applyRemoteAudioPreferences();
    this.emit();
    this.scheduleVoiceState();
  }

  private participantView(participant: Participant): VoiceParticipantView {
    this.loadPlayback(participant.identity);
    const audioPub = participant.getTrackPublication(Track.Source.Microphone);
    const cameraPub = participant.getTrackPublication(Track.Source.Camera);
    const screenPub = participant.getTrackPublication(Track.Source.ScreenShare);
    const screenAudioPub = participant.getTrackPublication(Track.Source.ScreenShareAudio);
    const screenShareAvailable = Boolean(screenPub);
    const screenShareAudioAvailable = Boolean(screenAudioPub);
    const screenShareViewing = participant.isLocal
      ? screenShareAvailable
      : this.watchingUserId === participant.identity;
    const screenShareSubscribing =
      !participant.isLocal && this.subscribingUserIds.has(participant.identity);
    return {
      userId: participant.identity,
      displayName: participant.name || participant.identity,
      avatarUrl: avatarFromMetadata(participant.metadata),
      local: participant.isLocal,
      speaking: participant.isSpeaking,
      quality: qualityName(participant.connectionQuality),
      microphoneEnabled: participant.isMicrophoneEnabled,
      cameraEnabled: participant.isCameraEnabled,
      screenShareAvailable,
      screenShareAudioAvailable,
      screenShareViewing,
      screenShareSubscribing,
      screenShareEnabled: screenShareAvailable,
      mutedByMe: this.locallyMuted.has(participant.identity),
      volume: this.localVolumes.get(participant.identity) ?? 1,
      screenStreamVolume: this.screenStreamVolumes.get(participant.identity) ?? 1,
      screenStreamMuted: this.screenStreamMuted.has(participant.identity),
      viewerQuality: this.viewerQuality.get(participant.identity) ?? "auto",
      audioTrack: (audioPub?.track as AttachableMediaTrack | undefined) ?? null,
      cameraTrack: (cameraPub?.track as AttachableMediaTrack | undefined) ?? null,
      screenTrack:
        screenShareViewing || screenShareSubscribing
          ? ((screenPub?.track as AttachableMediaTrack | undefined) ?? null)
          : null,
      screenAudioTrack:
        screenShareViewing
          ? ((screenAudioPub?.track as AttachableMediaTrack | undefined) ?? null)
          : null,
    };
  }

  private applyRemoteAudioPreferences(): void {
    if (!this.room) return;
    for (const participant of this.room.remoteParticipants.values()) {
      const micMuted = shouldSuppressRemoteAudio(
        this.snapshot.selfDeafened,
        this.snapshot.serverDeafened,
        this.locallyMuted.has(participant.identity),
      );
      const micVolume =
        (this.localVolumes.get(participant.identity) ?? 1) * (this.settings?.outputVolume ?? 1);
      const mic = participant.getTrackPublication(Track.Source.Microphone)?.track as
        | RemoteAudioTrack
        | undefined;
      mic?.setVolume(micMuted ? 0 : Math.max(0, Math.min(1, micVolume)));

      // Screen audio is independent of per-user mic mute/volume.
      const screenMuted =
        this.snapshot.selfDeafened ||
        this.snapshot.serverDeafened ||
        this.screenStreamMuted.has(participant.identity) ||
        this.watchingUserId !== participant.identity;
      const screenVolume =
        (this.screenStreamVolumes.get(participant.identity) ?? 1) *
        (this.settings?.outputVolume ?? 1);
      const screenAudio = participant.getTrackPublication(Track.Source.ScreenShareAudio)
        ?.track as RemoteAudioTrack | undefined;
      screenAudio?.setVolume(screenMuted ? 0 : Math.max(0, Math.min(1, screenVolume)));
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
      screenSharePublished: local.screenShareAvailable,
      screenShareAudioPublished: local.screenShareAudioAvailable,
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

  private clearScreenTrackListeners(): void {
    for (const cleanup of this.screenTrackCleanups) cleanup();
    this.screenTrackCleanups = [];
  }

  private clearTimers(): void {
    if (this.stateTimer !== null) window.clearTimeout(this.stateTimer);
    if (this.heartbeatTimer !== null) window.clearInterval(this.heartbeatTimer);
    if (this.releaseTimer !== null) window.clearTimeout(this.releaseTimer);
    this.stateTimer = null;
    this.heartbeatTimer = null;
    this.releaseTimer = null;
  }

  private patchScreenShare(patch: Partial<ScreenSharePublishState>): void {
    this.patch({ screenShare: { ...this.snapshot.screenShare, ...patch } });
  }

  private patch(patch: Partial<VoiceSessionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.snapshot);
  }
}

function isScreenSource(source: Track.Source): boolean {
  return source === Track.Source.ScreenShare || source === Track.Source.ScreenShareAudio;
}

function waitFor(predicate: () => boolean, timeoutMs: number, message: string): Promise<void> {
  if (predicate()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (predicate()) {
        window.clearInterval(timer);
        resolve();
      } else if (Date.now() - started >= timeoutMs) {
        window.clearInterval(timer);
        reject(new Error(message));
      }
    }, 50);
  });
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
