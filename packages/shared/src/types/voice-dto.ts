import type { VoiceCallMode, VoiceCallStatus, VoiceModerationAction } from "../constants/voice.js";

export interface VoicePermissionsDTO {
  connect: boolean;
  speak: boolean;
  useVoiceActivity: boolean;
  useVideo: boolean;
  shareScreen: boolean;
  streamAudio: boolean;
  moderateMembers: boolean;
}

export interface VoiceModerationStateDTO {
  serverMuted: boolean;
  serverDeafened: boolean;
  videoAllowed: boolean;
  screenShareAllowed: boolean;
}

export interface VoiceJoinDTO {
  scope: "workspace" | "dm";
  channelId: string | null;
  callId: string | null;
  serverUrl: string;
  token: string;
  expiresAt: string;
  permissions: VoicePermissionsDTO;
  moderation: VoiceModerationStateDTO;
  privacy: {
    encryptedInTransit: true;
    routedThroughOrrbitMediaServer: true;
    endToEndEncrypted: false;
    recording: false;
  };
}

export interface VoicePresenceParticipantDTO extends VoiceModerationStateDTO {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  /** Local mute: microphone is not published. */
  microphonePublished: boolean;
  /** Local deafen (client-reported). */
  selfDeafened: boolean;
  cameraPublished: boolean;
  screenSharePublished: boolean;
  screenShareAudioPublished: boolean;
  speaking: boolean;
  connectionQuality: "unknown" | "poor" | "good" | "excellent";
  joinedAt: string;
}

export interface VoiceChannelPresenceDTO {
  channelId: string;
  participants: VoicePresenceParticipantDTO[];
  participantCount: number;
  /** Monotonic room revision; stale snapshots must not overwrite newer ones. */
  revision: number;
}

export interface VoiceCallDTO {
  id: string;
  conversationId: string;
  startedById: string;
  mode: VoiceCallMode;
  status: VoiceCallStatus;
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  peakParticipants: number;
  participants: Array<{
    userId: string;
    joinedAt: string | null;
    leftAt: string | null;
    declinedAt: string | null;
    moderation: VoiceModerationStateDTO;
  }>;
}

export interface VoiceModerationResultDTO {
  action: VoiceModerationAction;
  targetUserId: string;
  channelId: string | null;
  callId: string | null;
  destinationChannelId?: string | null;
  state: VoiceModerationStateDTO;
}
